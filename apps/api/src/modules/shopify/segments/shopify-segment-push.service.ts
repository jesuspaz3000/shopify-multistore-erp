import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.schema.js';
import { SegmentsRepository } from '../../customers/index.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import {
  SEGMENT_CREATE_MUTATION,
  SEGMENT_DELETE_MUTATION,
  SEGMENT_UPDATE_MUTATION,
  type SegmentUserErrors,
  type ShopifySegment,
} from './shopify-segment.queries.js';
import { type SegmentPushRow, ShopifySegmentPushRepository } from './shopify-segment-push.repository.js';

/** Shopify rechazó el segmento (consulta no válida, nombre repetido...): no se reintenta solo. */
class ShopifySegmentRejected extends Error {}

const BATCH = 20;
const MAX_ATTEMPTS = 6;

const check = (errors: SegmentUserErrors) => {
  if (errors.length > 0) throw new ShopifySegmentRejected(errors.map((e) => e.message).join('; '));
};

/** Envía a Shopify los segmentos creados, cambiados o eliminados en el ERP (cola shopify_segment_pushes). */
@Injectable()
export class ShopifySegmentPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifySegmentPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: ShopifySegmentPushRepository,
    private readonly segments: SegmentsRepository,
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

  async processDue(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (;;) {
        const rows = await this.repo.claimDue(BATCH);
        for (const row of rows) await this.push(row);
        processed += rows.length;
        if (rows.length < BATCH) break;
      }
    } catch (error) {
      this.logger.error('Falló el envío de segmentos a Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async push(row: SegmentPushRow): Promise<void> {
    try {
      const segment = await this.segments.forPush(row.segmentId);
      if (!segment) return await this.repo.markSkipped(row, 'El segmento ya no existe en el ERP');
      if (segment.deletedAt) {
        if (!segment.shopifyGid) return await this.repo.markSkipped(row, 'Se eliminó antes de llegar a Shopify');
        const { segmentDelete: r } = await this.graphql<{ segmentDelete: { userErrors: SegmentUserErrors } }>(row, SEGMENT_DELETE_MUTATION, { id: segment.shopifyGid });
        // Ya no estaba en Shopify: nada que eliminar.
        if (!r.userErrors.some((e) => /not exist|not found|no existe/i.test(e.message))) check(r.userErrors);
        return await this.repo.markDone(row);
      }
      if (!segment.shopifyGid) {
        const { segmentCreate: r } = await this.graphql<{ segmentCreate: { segment: ShopifySegment | null; userErrors: SegmentUserErrors } }>(
          row,
          SEGMENT_CREATE_MUTATION,
          { name: segment.name, query: segment.query },
        );
        check(r.userErrors);
        await this.done(row, segment.id, r.segment!);
        return;
      }
      const { segmentUpdate: r } = await this.graphql<{ segmentUpdate: { segment: ShopifySegment | null; userErrors: SegmentUserErrors } }>(
        row,
        SEGMENT_UPDATE_MUTATION,
        { id: segment.shopifyGid, name: segment.name, query: segment.query },
      );
      check(r.userErrors);
      await this.done(row, segment.id, r.segment!);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      const rejected = error instanceof ShopifySegmentRejected;
      if (!(error instanceof HttpException) && !rejected) this.logger.error(`Envío del segmento ${row.segmentId} falló`, error instanceof Error ? error.stack : error);
      await this.repo.markFailed(row, message, MAX_ATTEMPTS, rejected);
    }
  }

  /** Enviado: queda vinculado con la fecha de Shopify (así la sincronización no lo vuelve a traer). */
  private async done(row: SegmentPushRow, segmentId: number, saved: ShopifySegment): Promise<void> {
    await this.repo.transaction(async (tx) => {
      await this.segments.linkToShopify(segmentId, saved.id, new Date(saved.lastEditDate), tx);
      await this.repo.markDone(row, tx);
    });
  }

  private graphql<T>(row: SegmentPushRow, query: string, variables: Record<string, unknown>): Promise<T> {
    return this.connection.graphql<T>(row.tenantId, row.shopId, query, variables);
  }
}
