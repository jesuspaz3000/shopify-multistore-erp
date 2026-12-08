import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.schema.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { ShopifyStockPushRepository, type StockPushRow } from './shopify-stock-push.repository.js';

/**
 * Ajuste por DIFERENCIA (+5 / -3) del disponible: no pisa el total, así no se pierden ventas que
 * Shopify haya hecho mientras tanto (por eso changeFromQuantity: null). La clave @idempotent (obligatoria
 * desde 2026-04) es la del envío: si un reintento llega a Shopify dos veces, se aplica una sola.
 */
export const ADJUST_STOCK_MUTATION = /* GraphQL */ `
  mutation ErpStockPush($input: InventoryAdjustQuantitiesInput!, $key: String!) {
    inventoryAdjustQuantities(input: $input) @idempotent(key: $key) {
      inventoryAdjustmentGroup { id }
      userErrors { field message }
    }
  }
`;

type AdjustPayload = {
  inventoryAdjustQuantities: { inventoryAdjustmentGroup: { id: string } | null; userErrors: { field: string[] | null; message: string }[] };
};

const BATCH = 50;
const MAX_ATTEMPTS = 6;

/** Envía a Shopify los cambios de stock del ERP que quedaron en la cola (shopify_stock_pushes). */
@Injectable()
export class ShopifyStockPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifyStockPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: ShopifyStockPushRepository,
    private readonly connection: ShopifyConnectionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    const every = this.config.get('SHOPIFY_STOCK_PUSH_INTERVAL_MS', { infer: true });
    if (every > 0) {
      this.timer = setInterval(() => void this.processDue(), every);
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Procesa los envíos que tocan ahora (de a 50). Devuelve cuántos procesó. */
  async processDue(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (;;) {
        const rows = await this.repo.claimDue(BATCH);
        if (rows.length === 0) break;
        for (const row of rows) await this.push(row);
        processed += rows.length;
        if (rows.length < BATCH) break;
      }
    } catch (error) {
      this.logger.error('Falló el envío de stock a Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async push(row: StockPushRow): Promise<void> {
    const { itemGid, locationGid } = await this.repo.shopifyIds(row);
    if (!itemGid) return this.repo.markSkipped(row.id, 'La variante ya no está vinculada a esta tienda de Shopify');
    if (!locationGid) return this.repo.markSkipped(row.id, 'La bodega ya no está vinculada a una ubicación de esta tienda');
    try {
      const data = await this.connection.graphql<AdjustPayload>(row.tenantId, row.shopId, ADJUST_STOCK_MUTATION, {
        key: `erp-stock-push-${row.id}`,
        input: {
          name: 'available',
          reason: row.reason,
          referenceDocumentUri: `gid://erp/InventoryAdjustment/${row.adjustmentId}`,
          changes: [{ delta: row.delta, inventoryItemId: itemGid, locationId: locationGid, changeFromQuantity: null }],
        },
      });
      const result = data.inventoryAdjustQuantities;
      if (result.userErrors.length > 0) {
        return this.repo.markFailed(row, `Shopify: ${result.userErrors.map((e) => e.message).join('; ')}`, MAX_ATTEMPTS);
      }
      await this.repo.markDone(row.id, result.inventoryAdjustmentGroup?.id ?? null);
    } catch (error) {
      // Tienda desconectada, Shopify caído o limitando, red: se reintenta más tarde con la misma clave.
      const message = error instanceof HttpException || error instanceof Error ? error.message : 'Error desconocido';
      await this.repo.markFailed(row, message, MAX_ATTEMPTS);
    }
  }
}
