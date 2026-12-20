import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  MAX_SYNC_ISSUES,
  SYNC_QUEUE_KINDS,
  type SyncActionResult,
  type SyncIssue,
  type SyncOverview,
  type SyncOverviewQuery,
  type SyncQueueKind,
  type SyncRetryAllData,
} from '@erp/contracts';
import type { Env } from '../../config/env.schema.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { hasPermission } from '../identity/index.js';
import { type SyncShopRow, SyncRepository } from './sync.repository.js';
import { SYNC_QUEUES, toIssue, toQueueSummary } from './sync.queries.js';

const NOT_FOUND = 'Envío no encontrado';

/** Estado de la sincronización con Shopify: revisiones por tienda, colas de envío y envíos con error. */
@Injectable()
export class SyncService {
  private readonly pollEveryMs: number;

  constructor(
    private readonly repo: SyncRepository,
    private readonly audit: AuditService,
    config: ConfigService<Env, true>,
  ) {
    this.pollEveryMs = config.get('SHOPIFY_POLL_INTERVAL_MS', { infer: true });
  }

  async overview(tenant: TenantContext, query: SyncOverviewQuery): Promise<SyncOverview> {
    const list = await this.visibleShops(tenant, query.shop);
    const ids = list.map((s) => s.id);
    const kinds = SYNC_QUEUE_KINDS.filter((k) => hasPermission(tenant.permissions, SYNC_QUEUES[k].read));
    const [lastSyncs, summaries, issues] = await Promise.all([
      this.repo.lastSyncs(ids),
      this.repo.summaries(tenant.tenantId, ids, kinds),
      this.repo.issues(tenant.tenantId, ids, kinds, MAX_SYNC_ISSUES),
    ]);
    const refs = new Map<number, SyncIssue['shop']>(list.map((s) => [s.id, { id: s.id, handle: s.handle, name: s.name }]));
    return {
      shops: list.map((s) => ({ id: s.id, handle: s.handle, name: s.name, connected: s.status === 'installed', lastSync: lastSyncs.get(s.id) ?? null })),
      pollEveryMs: this.pollEveryMs,
      queues: kinds.map((k) => toQueueSummary(k, summaries.get(k))),
      issues: issues.rows.map((r) => toIssue(r, refs)),
      issuesTotal: issues.total,
    };
  }

  /** Envíos con error y reintentando (para el inicio); null si el rol no ve ninguna cola. */
  async issueCounts(tenant: TenantContext, handle?: string): Promise<{ failed: number; retrying: number } | null> {
    const kinds = SYNC_QUEUE_KINDS.filter((k) => hasPermission(tenant.permissions, SYNC_QUEUES[k].read));
    if (kinds.length === 0) return null;
    const ids = (await this.visibleShops(tenant, handle)).map((s) => s.id);
    const summaries = [...(await this.repo.summaries(tenant.tenantId, ids, kinds)).entries()].map(([k, r]) => toQueueSummary(k, r));
    return { failed: summaries.reduce((n, q) => n + q.failed, 0), retrying: summaries.reduce((n, q) => n + q.retrying, 0) };
  }

  async retry(tenant: TenantContext, userId: number, kind: SyncQueueKind, id: number): Promise<SyncActionResult> {
    const ids = await this.allowedShopIds(tenant, kind);
    const shopId = await this.findOrFail(tenant, kind, id, ids);
    const done = await this.repo.retry(kind, tenant.tenantId, ids, [id]);
    if (done.length === 0) throw new ConflictException('Este envío ya no tiene errores');
    await this.record(tenant, userId, shopId, kind, [id], 'RETRY');
    return { affected: 1 };
  }

  async discard(tenant: TenantContext, userId: number, kind: SyncQueueKind, id: number): Promise<SyncActionResult> {
    const ids = await this.allowedShopIds(tenant, kind);
    const shopId = await this.findOrFail(tenant, kind, id, ids);
    if ((await this.repo.discard(kind, tenant.tenantId, ids, id)) === null) throw new ConflictException('Este envío ya no tiene errores');
    await this.record(tenant, userId, shopId, kind, [id], 'DISCARD');
    return { affected: 1 };
  }

  /** Reintenta los envíos que agotaron sus reintentos (de un tipo o de todos los que el rol puede tocar). */
  async retryAll(tenant: TenantContext, userId: number, input: SyncRetryAllData): Promise<SyncActionResult> {
    if (input.kind && !hasPermission(tenant.permissions, SYNC_QUEUES[input.kind].write)) throw new ForbiddenException('Tu rol no permite reintentar estos envíos');
    const kinds = input.kind ? [input.kind] : SYNC_QUEUE_KINDS.filter((k) => hasPermission(tenant.permissions, SYNC_QUEUES[k].write));
    const shopIds = (await this.visibleShops(tenant, input.shop)).map((s) => s.id);
    if (shopIds.length === 0) return { affected: 0 };
    let affected = 0;
    for (const kind of kinds) {
      const done = await this.repo.retry(kind, tenant.tenantId, shopIds);
      if (done.length > 0) await this.record(tenant, userId, input.shop && shopIds.length === 1 ? shopIds[0] : null, kind, done, 'RETRY');
      affected += done.length;
    }
    return { affected };
  }

  // ---------- internos ----------

  private async visibleShops(tenant: TenantContext, handle?: string): Promise<SyncShopRow[]> {
    const rows = await this.repo.shops(tenant.tenantId, handle);
    const visible = rows.filter((s) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(s.id));
    if (handle && visible.length === 0) throw new NotFoundException('Tienda no encontrada');
    return visible;
  }

  private async allowedShopIds(tenant: TenantContext, kind: SyncQueueKind): Promise<number[]> {
    if (!hasPermission(tenant.permissions, SYNC_QUEUES[kind].write)) throw new ForbiddenException('Tu rol no permite reintentar ni descartar estos envíos');
    return (await this.visibleShops(tenant)).map((s) => s.id);
  }

  private async findOrFail(tenant: TenantContext, kind: SyncQueueKind, id: number, shopIds: number[]): Promise<number> {
    const shopId = await this.repo.shopOf(kind, tenant.tenantId, id);
    if (shopId === null || !shopIds.includes(shopId)) throw new NotFoundException(NOT_FOUND);
    return shopId;
  }

  private record(tenant: TenantContext, userId: number, shopId: number | null, kind: SyncQueueKind, ids: number[], action: 'RETRY' | 'DISCARD') {
    return this.audit.record({
      tenantId: tenant.tenantId,
      shopId,
      userId,
      source: 'ERP_USER',
      entityType: 'ShopifyPush',
      entityId: ids.length === 1 ? ids[0] : null,
      action,
      changes: { kind, ids },
    });
  }
}
