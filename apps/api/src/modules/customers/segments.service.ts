import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  analyzeSegmentQuery,
  type CustomerShopifySync,
  type Paginated,
  paginated,
  type SegmentCreateInput,
  type SegmentListItem,
  type SegmentPreviewResponse,
  type SegmentResponse,
  segmentPreviewSchema,
  type SegmentsQuery,
  type SegmentStats,
  type SegmentUpdateInput,
} from '@erp/contracts';
import type { z } from 'zod';
import type { Tx } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { CustomersRepository } from './customers.repository.js';
import { customerListItem } from './customers.service.js';
import { SegmentNotEvaluable, segmentWhere } from './segment-sql.js';
import { type SegmentRow, type SegmentScope, SegmentsRepository } from './segments.repository.js';

const NOT_FOUND = 'Segmento no encontrado';
const UTC = 'UTC';

type Found = NonNullable<Awaited<ReturnType<SegmentsRepository['find']>>>;
type PushRow = Awaited<ReturnType<SegmentsRepository['pushesOf']>>[number];

/**
 * Segmentos de clientes (como en Shopify > Clientes > Segmentos): una condición sobre los clientes. Los de una tienda
 * se envían a ella; el ERP cuenta los clientes que la cumplen con los datos ya sincronizados.
 */
@Injectable()
export class SegmentsService {
  constructor(
    private readonly repo: SegmentsRepository,
    private readonly customers: CustomersRepository,
    private readonly audit: AuditService,
  ) {}

  /** Ordenados por nombre o por última actividad; el % de clientes se calcula solo para la página visible. */
  async list(tenant: TenantContext, query: SegmentsQuery): Promise<Paginated<SegmentListItem>> {
    const shopId = query.shop ? await this.resolveShop(tenant, query.shop) : undefined;
    const rows = await this.repo.list(tenant.tenantId, shopId, tenant.allowedShopIds, query.q);
    const dir = query.sort.startsWith('-') ? -1 : 1;
    const activity = (r: Found) => (r.segment.editedOn && r.segment.editedOn > r.segment.createdOn ? r.segment.editedOn : r.segment.createdOn).getTime();
    rows.sort((a, b) =>
      query.sort.endsWith('name')
        ? dir * a.segment.name.localeCompare(b.segment.name, 'es')
        : dir * (activity(a) - activity(b)) || b.segment.id - a.segment.id,
    );
    const visible = rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    const totals = new Map<string, Promise<number>>();
    const items = await Promise.all(visible.map(async (r) => this.item(r, await this.stats(tenant, r.segment, r.timezone, totals))));
    return paginated(items, rows.length, query);
  }

  async get(tenant: TenantContext, id: number): Promise<SegmentResponse> {
    const found = await this.findOrFail(tenant, id);
    const [push] = await this.repo.pushesOf([id]);
    const analysis = analyzeSegmentQuery(found.segment.query);
    return {
      ...this.item(found, await this.stats(tenant, found.segment, found.timezone)),
      query: found.segment.query,
      version: found.segment.version,
      unsupported: analysis.ok ? analysis.unsupported : [],
      shopify: pushStatus(push),
    };
  }

  async create(tenant: TenantContext, userId: number, input: SegmentCreateInput): Promise<SegmentResponse> {
    if (input.shopId) await this.assertShop(tenant, input.shopId);
    this.assertQuery(input.query, input.shopId);
    await this.assertName(tenant, input.shopId, input.name);
    const row = await this.repo.transaction(async (tx) => {
      const created = await this.repo.insert(
        { tenantId: tenant.tenantId, shopId: input.shopId, name: input.name, query: input.query, origin: 'ERP', createdByUserId: userId },
        tx,
      );
      await this.record(tx, tenant, userId, created.id, 'CREATE', { new: { name: input.name, query: input.query, shopId: input.shopId } });
      if (created.shopId) await this.repo.enqueuePush(tenant.tenantId, created.shopId, created.id, tx);
      return created;
    });
    return this.get(tenant, row.id);
  }

  async update(tenant: TenantContext, userId: number, id: number, input: SegmentUpdateInput): Promise<SegmentResponse> {
    const { segment: current } = await this.findOrFail(tenant, id);
    this.assertQuery(input.query, current.shopId);
    await this.assertName(tenant, current.shopId, input.name, id);
    await this.repo.transaction(async (tx) => {
      const saved = await this.repo.update(tenant.tenantId, id, input.version, { name: input.name, query: input.query }, tx);
      if (!saved) throw new ConflictException('Otra persona cambió este segmento. Recarga la página para ver sus cambios.');
      await this.record(tx, tenant, userId, id, 'UPDATE', { old: { name: current.name, query: current.query }, new: { name: input.name, query: input.query } });
      if (saved.shopId) await this.repo.enqueuePush(tenant.tenantId, saved.shopId, id, tx);
    });
    return this.get(tenant, id);
  }

  /** Copia en la misma tienda: "Copia de X" (o "Copia 2 de X"...). */
  async duplicate(tenant: TenantContext, userId: number, id: number): Promise<SegmentResponse> {
    const { segment } = await this.findOrFail(tenant, id);
    let name = `Copia de ${segment.name}`.slice(0, 255);
    for (let n = 2; await this.repo.nameTaken(tenant.tenantId, segment.shopId, name); n++) name = `Copia ${n} de ${segment.name}`.slice(0, 255);
    return this.create(tenant, userId, { shopId: segment.shopId, name, query: segment.query });
  }

  async remove(tenant: TenantContext, userId: number, ids: number[]): Promise<{ affected: number }> {
    for (const id of ids) await this.findOrFail(tenant, id);
    return this.repo.transaction(async (tx) => {
      const removed = await this.repo.softDelete(tenant.tenantId, ids, tx);
      for (const { id, ...old } of removed) {
        await this.record(tx, tenant, userId, id, 'DELETE', { old });
        if (old.shopId) await this.repo.enqueuePush(tenant.tenantId, old.shopId, id, tx);
      }
      return { affected: removed.length };
    });
  }

  async retryShopifyPush(tenant: TenantContext, id: number): Promise<{ queued: number }> {
    await this.findOrFail(tenant, id);
    return { queued: await this.repo.requeue(id) };
  }

  /** Prueba una condición sin guardarla: cuántos clientes la cumplen y una página de ellos. */
  async preview(tenant: TenantContext, input: z.output<typeof segmentPreviewSchema>): Promise<SegmentPreviewResponse> {
    if (input.shopId) await this.assertShop(tenant, input.shopId, { connected: false });
    const empty = { page: input.page, pageSize: input.pageSize, items: [], stats: null };
    const analysis = analyzeSegmentQuery(input.query);
    if (!analysis.ok) return { ...empty, message: analysis.error };
    if (analysis.unsupported.length) return { ...empty, message: notEvaluable(analysis.unsupported) };
    const scope: SegmentScope = { shopId: input.shopId, allowedShopIds: tenant.allowedShopIds };
    const tz = (input.shopId && (await this.repo.shopTimezone(input.shopId))) || UTC;
    const where = segmentWhere(analysis.expr, tz);
    const [count, total, page] = await Promise.all([
      this.repo.countCustomers(tenant.tenantId, scope, where),
      this.repo.countCustomers(tenant.tenantId, scope),
      this.customers.listPage(tenant.tenantId, { q: undefined, page: input.page, pageSize: input.pageSize }, input.shopId ?? undefined, tenant.allowedShopIds, where),
    ]);
    return { ...empty, message: null, stats: toStats(count, total), items: page.items.map(customerListItem) };
  }

  // ---------- internos ----------

  private async stats(tenant: TenantContext, s: SegmentRow, timezone: string | null, totals = new Map<string, Promise<number>>()): Promise<SegmentStats> {
    const analysis = analyzeSegmentQuery(s.query);
    if (!analysis.ok || analysis.unsupported.length) return null;
    const scope: SegmentScope = { shopId: s.shopId, allowedShopIds: tenant.allowedShopIds };
    try {
      const where = segmentWhere(analysis.expr, timezone || UTC);
      const key = String(s.shopId ?? 'erp');
      if (!totals.has(key)) totals.set(key, this.repo.countCustomers(tenant.tenantId, scope));
      const [count, total] = await Promise.all([this.repo.countCustomers(tenant.tenantId, scope, where), totals.get(key)!]);
      return toStats(count, total);
    } catch (e) {
      if (e instanceof SegmentNotEvaluable) return null;
      throw e;
    }
  }

  private item(r: Found, stats: SegmentStats): SegmentListItem {
    const s = r.segment;
    const edited = s.editedOn && s.editedOn > s.createdOn;
    return {
      id: s.id,
      name: s.name,
      shop: s.shopId ? { id: s.shopId, name: r.shopName ?? '' } : null,
      stats,
      lastActivityAt: (edited ? s.editedOn! : s.createdOn).toISOString(),
      lastActivity: edited ? 'EDITED' : 'CREATED',
      createdBy: s.origin === 'SHOPIFY' ? { kind: 'SHOPIFY' } : { kind: 'USER', name: r.creator },
    };
  }

  /** Condición válida. En un segmento solo del ERP todos los filtros deben poder contarse aquí. */
  private assertQuery(query: string, shopId: number | null): void {
    const analysis = analyzeSegmentQuery(query);
    if (!analysis.ok) throw new BadRequestException(analysis.error);
    if (!shopId && analysis.unsupported.length) throw new BadRequestException(`${notEvaluable(analysis.unsupported)} Crea el segmento en una tienda.`);
  }

  private async assertName(tenant: TenantContext, shopId: number | null, name: string, exceptId?: number): Promise<void> {
    if (await this.repo.nameTaken(tenant.tenantId, shopId, name, exceptId)) throw new ConflictException('Ya existe un segmento con ese nombre');
  }

  private async findOrFail(tenant: TenantContext, id: number): Promise<Found> {
    const found = await this.repo.find(tenant.tenantId, id);
    const shopId = found?.segment.shopId;
    if (!found || (shopId && tenant.allowedShopIds && !tenant.allowedShopIds.includes(shopId))) throw new NotFoundException(NOT_FOUND);
    return found;
  }

  private async resolveShop(tenant: TenantContext, handle: string): Promise<number> {
    const id = await this.customers.shopIdByHandle(tenant.tenantId, handle);
    if (!id || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(id))) throw new NotFoundException('Tienda no encontrada');
    return id;
  }

  private async assertShop(tenant: TenantContext, shopId: number, opts = { connected: true }): Promise<void> {
    const shop = await this.customers.shop(tenant.tenantId, shopId);
    if (!shop || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(shopId))) throw new BadRequestException('La tienda no existe');
    if (opts.connected && !shop.connected) throw new BadRequestException('La tienda no está conectada a Shopify');
  }

  private record(tx: Tx, tenant: TenantContext, userId: number, entityId: number, action: 'CREATE' | 'UPDATE' | 'DELETE', changes: Record<string, unknown>) {
    return this.audit.record({ tenantId: tenant.tenantId, userId, source: 'ERP_USER', entityType: 'CustomerSegment', entityId, action, changes }, tx);
  }
}

const toStats = (count: number, total: number): SegmentStats => ({ count, total, percent: total ? Math.round((count / total) * 1000) / 10 : 0 });

const notEvaluable = (attrs: string[]) => `El ERP aún no puede contar clientes con ${attrs.join(', ')} (depende de pedidos u otros datos que solo tiene Shopify).`;

function pushStatus(push: PushRow | undefined): CustomerShopifySync | null {
  if (!push) return null;
  return { status: push.status === 'processing' ? 'pending' : push.status, message: push.lastError, pushedAt: push.pushedAt?.toISOString() ?? null };
}
