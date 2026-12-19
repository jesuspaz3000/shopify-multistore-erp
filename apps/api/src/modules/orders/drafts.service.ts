import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  DRAFT_ORDER_STATUS_LABELS,
  type DraftOrderDetail,
  type DraftOrderListItem,
  type DraftOrderSaveResult,
  type DraftOrdersPage,
  type DraftOrdersQuery,
  draftOrderCompleteSchema,
  draftOrderSaveSchema,
  draftOrderUpdateSchema,
  ORDER_ID_PATTERN,
  type OrderCreateResult,
  type OrderShopRef,
  paginated,
} from '@erp/contracts';
import type { z } from 'zod';
import type { TenantContext } from '../../shared/http/request-context.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { draftGid, DRAFT_QUERY, DRAFTS_QUERY, draftsSearch, type ShopifyDraftDetail, type ShopifyDraftListNode, toDraftDetail, toDraftListItem, toDraftsCsv } from './drafts.queries.js';
import { DRAFT_CREATE, DRAFT_DELETE, DRAFT_UPDATE, erpOrderId, toDraftInput } from './orders.queries.js';
import { OrdersService, ref, type ShopRow } from './orders.service.js';

const NOT_FOUND = 'Borrador no encontrado';
const BATCH = 250;
const MAX_PER_SHOP = 2500;

/**
 * Borradores (Shopify > Pedidos > Borradores): pedidos preliminares que aún no son pedidos. Viven solo en Shopify,
 * como los pedidos; se guardan allí y, al completarlos, Shopify crea el pedido.
 */
@Injectable()
export class DraftOrdersService {
  constructor(
    private readonly orders: OrdersService,
    private readonly shopify: ShopifyConnectionService,
  ) {}

  async list(tenant: TenantContext, query: DraftOrdersQuery): Promise<DraftOrdersPage> {
    const list = await this.orders.shopsFor(tenant, query.shop);
    const search = draftsSearch(query.tab, query.q);
    const need = query.page * query.pageSize;
    const items: DraftOrderListItem[] = [];
    let total = 0;
    const missingScope: OrderShopRef[] = [];
    const failed: DraftOrdersPage['failed'] = [];
    await Promise.all(
      list.map(async (shop) => {
        try {
          const { nodes, count } = await this.firstDrafts(tenant.tenantId, shop.id, search, need);
          items.push(...nodes.map((n) => toDraftListItem(ref(shop), n)));
          total += count;
        } catch (error) {
          this.orders.shopFailed(shop, error, missingScope, failed, 'No se pudieron leer los borradores');
        }
      }),
    );
    items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
    return { ...paginated(items.slice((query.page - 1) * query.pageSize, need), total, query), missingScope, failed };
  }

  async exportCsv(tenant: TenantContext, query: DraftOrdersQuery): Promise<string> {
    const list = await this.orders.shopsFor(tenant, query.shop);
    const search = draftsSearch(query.tab, query.q);
    const items = (
      await Promise.all(
        list.map(async (shop) => {
          const { nodes } = await this.orders.call(() => this.firstDrafts(tenant.tenantId, shop.id, search, MAX_PER_SHOP));
          return nodes.map((n) => toDraftListItem(ref(shop), n));
        }),
      )
    )
      .flat()
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return toDraftsCsv(items, DRAFT_ORDER_STATUS_LABELS);
  }

  async get(tenant: TenantContext, id: string): Promise<DraftOrderDetail> {
    const { shop, draft } = await this.load(tenant, id);
    return toDraftDetail({ ...ref(shop), currency: shop.currencyCode, domain: shop.myshopifyDomain }, draft);
  }

  /** Guardar un pedido nuevo como borrador (sin crear el pedido). */
  async create(tenant: TenantContext, userId: number, body: z.output<typeof draftOrderSaveSchema>): Promise<DraftOrderSaveResult> {
    const shop = await this.orders.shopOrFail(tenant, body.shopId, BadRequestException);
    if (!body.draft.lineItems.length) throw new BadRequestException('Agrega al menos un producto.');
    const created = await this.orders.mutate<{ draftOrder: { id: string; name: string } | null }>(tenant.tenantId, shop.id, DRAFT_CREATE, {
      input: toDraftInput(body.draft, body.draft.currency ?? shop.currencyCode),
    });
    const draft = created.result.draftOrder;
    if (!draft) throw new BadRequestException('Shopify no pudo guardar el borrador');
    const id = erpOrderId(shop.id, draft.id);
    await this.orders.record(tenant, userId, shop.id, id, 'CREATE', { name: draft.name, lines: body.draft.lineItems.length }, 'DraftOrder');
    return { id, name: draft.name };
  }

  async update(tenant: TenantContext, userId: number, id: string, body: z.output<typeof draftOrderUpdateSchema>): Promise<DraftOrderDetail> {
    const { shop, draft } = await this.loadOpen(tenant, id);
    await this.save(tenant.tenantId, shop, draft, body.draft);
    await this.orders.record(tenant, userId, shop.id, id, 'UPDATE', { lines: body.draft.lineItems.length }, 'DraftOrder');
    return this.get(tenant, id);
  }

  /** Guarda lo editado y crea el pedido (pagado o con el pago pendiente). */
  async complete(tenant: TenantContext, userId: number, id: string, body: z.output<typeof draftOrderCompleteSchema>): Promise<OrderCreateResult> {
    const { shop, draft } = await this.loadOpen(tenant, id);
    const terms = body.payment.kind === 'pending' ? await this.orders.paymentTerms(tenant.tenantId, shop.id, body.payment.terms) : null;
    await this.save(tenant.tenantId, shop, draft, body.draft, terms);
    const order = await this.orders.completeDraft(tenant.tenantId, shop.id, draft.id);
    await this.orders.record(tenant, userId, shop.id, id, 'COMPLETE', { order: order.name, payment: body.payment }, 'DraftOrder');
    await this.orders.record(tenant, userId, shop.id, order.id, 'CREATE', { name: order.name, payment: body.payment, draft: draft.name });
    return order;
  }

  async remove(tenant: TenantContext, userId: number, id: string): Promise<void> {
    const { shop, draft } = await this.loadOpen(tenant, id);
    await this.orders.mutate(tenant.tenantId, shop.id, DRAFT_DELETE, { input: { id: draft.id } });
    await this.orders.record(tenant, userId, shop.id, id, 'DELETE', { name: draft.name }, 'DraftOrder');
  }

  // ---------- internos ----------

  private async save(tenantId: number, shop: ShopRow, current: ShopifyDraftDetail, next: z.output<typeof draftOrderUpdateSchema>['draft'], paymentTerms?: Record<string, unknown> | null) {
    if (!next.lineItems.length) throw new BadRequestException('Agrega al menos un producto.');
    const input = toDraftInput(next, next.currency ?? shop.currencyCode, { customerChanged: (current.customer?.id ?? null) !== next.customerId });
    if (paymentTerms) input.paymentTerms = paymentTerms;
    await this.orders.mutate(tenantId, shop.id, DRAFT_UPDATE, { id: current.id, input });
  }

  private async load(tenant: TenantContext, id: string): Promise<{ shop: ShopRow; draft: ShopifyDraftDetail }> {
    const match = ORDER_ID_PATTERN.exec(id);
    if (!match) throw new NotFoundException(NOT_FOUND);
    const shop = await this.orders.shopOrFail(tenant, Number(match[1]), NotFoundException).catch((error: unknown) => {
      throw error instanceof NotFoundException ? new NotFoundException(NOT_FOUND) : error;
    });
    const { draftOrder } = await this.orders.call(() =>
      this.shopify.graphql<{ draftOrder: ShopifyDraftDetail | null }>(tenant.tenantId, shop.id, DRAFT_QUERY, { id: draftGid(match[2]!) }),
    );
    if (!draftOrder) throw new NotFoundException(NOT_FOUND);
    return { shop, draft: draftOrder };
  }

  /** Un borrador completado ya es un pedido: no se edita ni se borra. */
  private async loadOpen(tenant: TenantContext, id: string) {
    const loaded = await this.load(tenant, id);
    if (loaded.draft.status === 'COMPLETED') throw new BadRequestException(`Este borrador ya se convirtió en el pedido ${loaded.draft.order?.name ?? ''}`.trim() + '.');
    return loaded;
  }

  private async firstDrafts(tenantId: number, shopId: number, query: string | null, need: number): Promise<{ nodes: ShopifyDraftListNode[]; count: number }> {
    const nodes: ShopifyDraftListNode[] = [];
    let after: string | null = null;
    let count = 0;
    const limit = Math.min(need, MAX_PER_SHOP);
    do {
      type Res = { draftOrders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ShopifyDraftListNode[] }; draftOrdersCount: { count: number } | null };
      const data: Res = await this.shopify.graphql<Res>(tenantId, shopId, DRAFTS_QUERY, { first: Math.min(BATCH, limit - nodes.length), after, query });
      nodes.push(...data.draftOrders.nodes);
      count = data.draftOrdersCount?.count ?? nodes.length;
      after = data.draftOrders.pageInfo.hasNextPage ? data.draftOrders.pageInfo.endCursor : null;
    } while (after && nodes.length < limit);
    return { nodes, count };
  }
}
