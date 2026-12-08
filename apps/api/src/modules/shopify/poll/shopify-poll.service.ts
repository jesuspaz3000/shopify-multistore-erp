import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.schema.js';
import { ShopifyImportRepository } from '../import/shopify-import.repository.js';
import { ShopifyImportService } from '../import/shopify-import.service.js';

/** Margen al buscar cambios: relojes distintos (Shopify / ERP) no hacen perder nada; reprocesar no duplica. */
const OVERLAP_MS = 2 * 60_000;

/**
 * Sincronización periódica Shopify -> ERP sin webhooks (no necesita exponer la API): cada
 * SHOPIFY_POLL_INTERVAL_MS revisa cada tienda conectada y trae solo lo que cambió desde la última vez.
 */
@Injectable()
export class ShopifyPollService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifyPollService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly every: number;

  constructor(
    private readonly importer: ShopifyImportService,
    private readonly repo: ShopifyImportRepository,
    config: ConfigService<Env, true>,
  ) {
    this.every = config.get('SHOPIFY_POLL_INTERVAL_MS', { infer: true });
  }

  onApplicationBootstrap() {
    if (this.every > 0) {
      // Se revisa cada 15 s si alguna tienda ya toca (cada tienda, como mucho una vez por intervalo).
      this.timer = setInterval(() => void this.processDue(), Math.min(this.every, 15_000));
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  /** Revisa las tiendas que tocan. `everyMs` = cada cuánto se revisa una misma tienda. Devuelve cuántas revisó. */
  async processDue(everyMs = this.every): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (const shop of await this.repo.claimDuePolls(everyMs)) {
        await this.poll(shop);
        processed++;
      }
    } catch (error) {
      this.logger.error('Falló la sincronización periódica con Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  /** Revisa ya una tienda (sin esperar su turno). false si otra instancia la está revisando. */
  async pollNow(shopId: number): Promise<boolean> {
    const shop = await this.repo.claimShopPoll(shopId);
    if (!shop) return false;
    await this.poll(shop);
    return true;
  }

  private async poll({ tenantId, shopId, cursorAt }: { tenantId: number; shopId: number; cursorAt: Date | null }) {
    const startedAt = new Date();
    try {
      // Importada antes de existir la sincronización: desde el último dato traído (o desde ahora).
      const since = cursorAt ?? (await this.repo.lastSyncedAt(shopId)) ?? startedAt;
      const result = await this.importer.pollShop(tenantId, shopId, new Date(since.getTime() - (cursorAt ? 0 : OVERLAP_MS)));
      if (!result) return await this.repo.finishPoll(shopId, { error: 'La tienda se estaba importando: se revisará en la próxima vuelta' });
      await this.repo.finishPoll(shopId, { cursorAt: new Date(startedAt.getTime() - OVERLAP_MS), result });
    } catch (error) {
      // Tienda desconectada, Shopify caído o limitando, red: el cursor no avanza (se reintenta todo).
      const message = error instanceof HttpException || error instanceof Error ? error.message : 'Error desconocido';
      if (!(error instanceof HttpException)) this.logger.error(`Sincronización de la tienda ${shopId} falló`, error instanceof Error ? error.stack : error);
      await this.repo.finishPoll(shopId, { error: message });
    }
  }
}
