import { BadRequestException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  ORDER_DELIVERY_METHOD_LABELS,
  ORDER_DELIVERY_STATUS_LABELS,
  ORDER_FINANCIAL_STATUS_LABELS,
  ORDER_FULFILLMENT_STATUS_LABELS,
  ORDER_ID_PATTERN,
  type OrderCalculation,
  type OrderCreateResult,
  type OrderDetail,
  type OrderListItem,
  type OrderLookupQuery,
  type OrderLookupResult,
  type OrderMetric,
  type OrderMetrics,
  type OrderPendingCounts,
  type OrderPaymentTerms,
  type OrdersPage,
  type OrderShopRef,
  type OrdersQuery,
  type OrderUpdateInput,
  orderCalculateSchema,
  orderCancelSchema,
  orderCreateSchema,
  orderFulfillSchema,
  paginated,
} from '@erp/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { DB, type Database } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { customers } from '../customers/customers.schema.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { shops } from '../shops/shops.schema.js';
import {
  averageFulfillTime,
  DRAFT_CALCULATE,
  DRAFT_COMPLETE,
  DRAFT_CREATE,
  DRAFT_DELETE,
  erpOrderId,
  FULFILL_TIME_QUERY,
  LOOKUP_CUSTOMERS,
  LOOKUP_PRODUCTS,
  METRIC_QUERIES,
  metricSeries,
  ORDER_CANCEL,
  ORDER_CLOSE,
  ORDER_FULFILL,
  ORDER_MARK_PAID,
  ORDER_NEIGHBORS_QUERY,
  ORDER_OPEN,
  ORDER_QUERY,
  ORDER_UPDATE,
  OPEN_DRAFTS_COUNT_QUERY,
  ORDERS_QUERY,
  orderGid,
  ordersSearch,
  PAYMENT_TERMS_QUERY,
  PENDING_COUNTS_QUERY,
  type PendingCountsResponse,
  SHOPIFYQL_QUERY,
  type ShopifyCalculated,
  type ShopifyOrderDetail,
  type ShopifyOrderListNode,
  startOfTodayIn,
  termsTemplate,
  toCalculation,
  toDetail,
  toDraftInput,
  toListItem,
  toLookupCustomers,
  toLookupProducts,
  toOrdersCsv,
  translateOrderError,
} from './orders.queries.js';

export type ShopRow = { id: number; name: string; status: string; currencyCode: string; ianaTimezone: string | null; myshopifyDomain: string | null };
type UserErrors = { field: string[] | null; message: string }[];
type MutationResult<T = object> = { result: T & { userErrors: UserErrors } };

const NOT_FOUND = 'Pedido no encontrado';
/** Hasta 250 pedidos por consulta; una página profunda en "todas las tiendas" lee como mucho 2500 por tienda. */
const BATCH = 250;
const MAX_ORDERS_PER_SHOP = 2500;

const isMissingScope = (message: string) => /read_orders|write_orders|read_draft_orders|write_draft_orders|fulfillment_orders|access denied/i.test(message);
const MISSING_SCOPE =
  'La app de Shopify aún no tiene permiso para los pedidos de esta tienda. Agrega read_orders, write_orders, write_draft_orders y write_merchant_managed_fulfillment_orders en Shopify Dev y pulsa Actualizar en Configuración → Tiendas.';

/**
 * Pedidos (Shopify > Pedidos). Viven solo en Shopify: el ERP los lee y guarda cada cambio directamente allí, así
 * lo que se hace en cualquiera de los dos lados se ve al momento y Shopify valida cada cambio.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly shopify: ShopifyConnectionService,
    private readonly audit: AuditService,
  ) {}

  // ---------- listado ----------

  async list(tenant: TenantContext, query: OrdersQuery): Promise<OrdersPage> {
    const list = await this.shopsFor(tenant, query.shop);
    const search = ordersSearch(query.tab, query.q);
    const need = query.page * query.pageSize;
    const items: OrderListItem[] = [];
    let total = 0;
    const missingScope: OrderShopRef[] = [];
    const failed: OrdersPage['failed'] = [];
    await Promise.all(
      list.map(async (shop) => {
        try {
          const { nodes, count } = await this.firstOrders(tenant.tenantId, shop.id, search, need);
          items.push(...nodes.map((n) => toListItem(ref(shop), n)));
          total += count;
        } catch (error) {
          this.shopFailed(shop, error, missingScope, failed, 'No se pudieron leer los pedidos');
        }
      }),
    );
    items.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const page = items.slice((query.page - 1) * query.pageSize, need);
    return { ...paginated(page, total, query), missingScope, failed };
  }

  /** CSV con los pedidos de la pestaña y la búsqueda (hasta 2500 por tienda, los más recientes primero). */
  async exportCsv(tenant: TenantContext, query: OrdersQuery): Promise<string> {
    const list = await this.shopsFor(tenant, query.shop);
    const search = ordersSearch(query.tab, query.q);
    const items = (
      await Promise.all(
        list.map(async (shop) => {
          const { nodes } = await this.call(() => this.firstOrders(tenant.tenantId, shop.id, search, MAX_ORDERS_PER_SHOP));
          return nodes.map((n) => toListItem(ref(shop), n));
        }),
      )
    )
      .flat()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return toOrdersCsv(items, {
      financial: ORDER_FINANCIAL_STATUS_LABELS,
      fulfillment: ORDER_FULFILLMENT_STATUS_LABELS,
      delivery: ORDER_DELIVERY_STATUS_LABELS,
      method: ORDER_DELIVERY_METHOD_LABELS,
    });
  }

  /** Indicadores de hoy (en la zona horaria de cada tienda), sumados entre las tiendas. */
  /**
   * Lo pendiente para el inicio: pedidos por preparar, por cobrar y borradores abiertos (sumados entre tiendas).
   * openDrafts es null si ninguna tienda dio el permiso de borradores.
   */
  async pendingCounts(tenant: TenantContext, handle: string | undefined): Promise<OrderPendingCounts> {
    const list = await this.shopsFor(tenant, handle);
    const result: OrderPendingCounts = { toFulfill: 0, unpaid: 0, openDrafts: null, failed: [] };
    await Promise.all(
      list.map(async (shop) => {
        const [orders, drafts] = await Promise.allSettled([
          this.shopify.graphql<PendingCountsResponse>(tenant.tenantId, shop.id, PENDING_COUNTS_QUERY, {
            fulfill: ordersSearch('unfulfilled', undefined),
            unpaid: ordersSearch('unpaid', undefined),
          }),
          this.shopify.graphql<{ draftOrdersCount: { count: number } | null }>(tenant.tenantId, shop.id, OPEN_DRAFTS_COUNT_QUERY),
        ]);
        if (orders.status === 'rejected') {
          const message = orders.reason instanceof Error ? orders.reason.message : String(orders.reason);
          if (!isMissingScope(message)) this.logger.warn('No se pudieron contar los pedidos pendientes', { shopId: shop.id, message });
          result.failed.push({ id: shop.id, name: shop.name, message: isMissingScope(message) ? MISSING_SCOPE : message });
        } else {
          result.toFulfill += orders.value.toFulfill?.count ?? 0;
          result.unpaid += orders.value.unpaid?.count ?? 0;
        }
        if (drafts.status === 'fulfilled') result.openDrafts = (result.openDrafts ?? 0) + (drafts.value.draftOrdersCount?.count ?? 0);
      }),
    );
    result.failed.sort((a, b) => a.id - b.id);
    return result;
  }

  async metrics(tenant: TenantContext, handle: string | undefined): Promise<OrderMetrics> {
    const list = await this.shopsFor(tenant, handle);
    const missingScope: OrderShopRef[] = [];
    const failed: OrderMetrics['failed'] = [];
    const results = await Promise.all(
      list.map(async (shop) => {
        try {
          const since = startOfTodayIn(shop.ianaTimezone);
          const [sales, fulfillments, fulfillTime] = await Promise.all([
            this.shopifyql(tenant.tenantId, shop.id, METRIC_QUERIES.sales),
            this.shopifyql(tenant.tenantId, shop.id, METRIC_QUERIES.fulfillments),
            this.shopify
              .graphql<{ orders: { nodes: { createdAt: string; fulfillments: { createdAt: string }[] }[] } }>(tenant.tenantId, shop.id, FULFILL_TIME_QUERY, {
                query: `updated_at:>='${since.toISOString()}'`,
              })
              .then((d) => averageFulfillTime(d.orders.nodes, since)),
          ]);
          return { shop, sales, fulfillments, fulfillTime };
        } catch (error) {
          this.shopFailed(shop, error, missingScope, failed, 'No se pudieron leer los indicadores de pedidos');
          return null;
        }
      }),
    );
    const ok = results.filter((r) => r !== null);
    const currencies = [...new Set(ok.map((r) => r.shop.currencyCode))];
    const sum = (pick: (r: (typeof ok)[number]) => { total: number | null; points: number[] }): Pick<OrderMetric, 'value' | 'points'> => {
      const series = ok.map(pick);
      const values = series.map((s) => s.total).filter((v): v is number => v !== null);
      const length = Math.max(0, ...series.map((s) => s.points.length));
      return {
        value: values.length ? values.reduce((a, b) => a + b, 0) : ok.length ? 0 : null,
        points: Array.from({ length }, (_, i) => series.reduce((acc, s) => acc + (s.points[i] ?? 0), 0)),
      };
    };
    const times = ok.map((r) => r.fulfillTime).filter((v): v is number => v !== null);
    const metrics: OrderMetric[] = [
      { key: 'orders', currency: null, ...sum((r) => metricSeries(r.sales, 'orders')) },
      { key: 'items', currency: null, ...sum((r) => metricSeries(r.sales, 'quantity_ordered')) },
      // Importes de varias monedas no se suman.
      currencies.length === 1
        ? { key: 'reversals', currency: currencies[0]!, ...sum((r) => metricSeries(r.sales, 'sales_reversals')) }
        : { key: 'reversals', currency: null, value: null, points: [] },
      { key: 'fulfilled', currency: null, ...sum((r) => metricSeries(r.fulfillments, 'orders_fulfilled')) },
      { key: 'delivered', currency: null, ...sum((r) => metricSeries(r.fulfillments, 'orders_delivered')) },
      { key: 'fulfillTime', currency: null, value: times.length ? Math.round(times.reduce((a, b) => a + b, 0) / times.length) : null, points: [] },
    ];
    return { metrics, missingScope, failed };
  }

  // ---------- detalle ----------

  async get(tenant: TenantContext, id: string): Promise<OrderDetail> {
    const { shop, gid } = await this.locate(tenant, id);
    const { order } = await this.call(() => this.shopify.graphql<{ order: ShopifyOrderDetail | null }>(tenant.tenantId, shop.id, ORDER_QUERY, { id: gid }));
    if (!order) throw new NotFoundException(NOT_FOUND);
    const at = order.createdAt;
    const [neighbors, customerErpId] = await Promise.all([
      this.shopify
        .graphql<{ newer: { nodes: { legacyResourceId: string }[] }; older: { nodes: { legacyResourceId: string }[] } }>(tenant.tenantId, shop.id, ORDER_NEIGHBORS_QUERY, {
          newer: `created_at:>'${at}'`,
          older: `created_at:<'${at}'`,
        })
        .catch(() => null),
      order.customer ? this.customerErpId(tenant.tenantId, shop.id, order.customer.id) : null,
    ]);
    return toDetail({ ...ref(shop), currency: shop.currencyCode, timezone: shop.ianaTimezone, domain: shop.myshopifyDomain }, order, {
      customerErpId,
      newer: neighbors?.newer.nodes[0]?.legacyResourceId ?? null,
      older: neighbors?.older.nodes[0]?.legacyResourceId ?? null,
    });
  }

  // ---------- cambios ----------

  async update(tenant: TenantContext, userId: number, id: string, input: OrderUpdateInput): Promise<OrderDetail> {
    const { shop, gid } = await this.locate(tenant, id);
    const fields = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined));
    if (!Object.keys(fields).length) return this.get(tenant, id);
    // Shopify borra la nota con "" (null no la cambia).
    await this.mutate(tenant.tenantId, shop.id, ORDER_UPDATE, { input: { id: gid, ...fields, ...(fields.note === null ? { note: '' } : {}) } });
    await this.record(tenant, userId, shop.id, id, 'UPDATE', fields);
    return this.get(tenant, id);
  }

  async markAsPaid(tenant: TenantContext, userId: number, id: string): Promise<OrderDetail> {
    const { shop, gid } = await this.locate(tenant, id);
    await this.mutate(tenant.tenantId, shop.id, ORDER_MARK_PAID, { input: { id: gid } });
    await this.record(tenant, userId, shop.id, id, 'MARK_PAID', {});
    return this.get(tenant, id);
  }

  async fulfill(tenant: TenantContext, userId: number, id: string, input: z.output<typeof orderFulfillSchema>): Promise<OrderDetail> {
    const { shop } = await this.locate(tenant, id);
    const order = await this.get(tenant, id);
    // Solo órdenes de preparación de este pedido.
    if (!order.fulfillmentOrders.some((f) => f.id === input.fulfillmentOrderId && f.canFulfill)) throw new BadRequestException('Esto ya se preparó o no se puede preparar desde el ERP.');
    const tracking = input.tracking && (input.tracking.number || input.tracking.url || input.tracking.company) ? input.tracking : null;
    await this.mutate(tenant.tenantId, shop.id, ORDER_FULFILL, {
      fulfillment: {
        lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: input.fulfillmentOrderId }],
        notifyCustomer: input.notifyCustomer,
        ...(tracking ? { trackingInfo: tracking } : {}),
      },
    });
    await this.record(tenant, userId, shop.id, id, 'FULFILL', { fulfillmentOrderId: input.fulfillmentOrderId, tracking });
    return this.get(tenant, id);
  }

  async archive(tenant: TenantContext, userId: number, id: string, archived: boolean): Promise<OrderDetail> {
    const { shop, gid } = await this.locate(tenant, id);
    await this.mutate(tenant.tenantId, shop.id, archived ? ORDER_CLOSE : ORDER_OPEN, { input: { id: gid } });
    await this.record(tenant, userId, shop.id, id, archived ? 'ARCHIVE' : 'UNARCHIVE', {});
    return this.get(tenant, id);
  }

  async cancel(tenant: TenantContext, userId: number, id: string, input: z.output<typeof orderCancelSchema>): Promise<OrderDetail> {
    const { shop, gid } = await this.locate(tenant, id);
    await this.mutate(tenant.tenantId, shop.id, ORDER_CANCEL, {
      orderId: gid,
      reason: input.reason,
      restock: input.restock,
      notifyCustomer: input.notifyCustomer,
      staffNote: input.staffNote || null,
      refundMethod: input.refund ? { originalPaymentMethodsRefund: true } : null,
    });
    await this.record(tenant, userId, shop.id, id, 'CANCEL', { reason: input.reason, refund: input.refund, restock: input.restock });
    // Shopify cancela en segundo plano: unos segundos de espera para devolver el pedido ya cancelado.
    for (let i = 0; i < 6; i++) {
      const order = await this.get(tenant, id);
      if (order.cancelledAt || i === 5) return order;
      await new Promise((r) => setTimeout(r, 500));
    }
    return this.get(tenant, id);
  }

  // ---------- crear ----------

  async lookup(tenant: TenantContext, query: OrderLookupQuery): Promise<OrderLookupResult> {
    const shop = await this.shopOrFail(tenant, query.shopId, BadRequestException);
    const q = query.q.replace(/["\\]/g, ' ').trim() || null;
    type Shop = { shop: { enabledPresentmentCurrencies: string[] } };
    const currencies = (d: Shop) => [...new Set([shop.currencyCode, ...d.shop.enabledPresentmentCurrencies])];
    if (query.kind === 'products') {
      const data = await this.call(() => this.shopify.graphql<Shop & { products: { nodes: Parameters<typeof toLookupProducts>[0] } }>(tenant.tenantId, shop.id, LOOKUP_PRODUCTS, { q }));
      return { products: toLookupProducts(data.products.nodes), customers: [], currency: shop.currencyCode, currencies: currencies(data) };
    }
    const data = await this.call(() => this.shopify.graphql<Shop & { customers: { nodes: Parameters<typeof toLookupCustomers>[0] } }>(tenant.tenantId, shop.id, LOOKUP_CUSTOMERS, { q }));
    return { products: [], customers: toLookupCustomers(data.customers.nodes), currency: shop.currencyCode, currencies: currencies(data) };
  }

  /** Totales con impuestos y descuentos calculados por Shopify (no guarda nada). */
  async calculate(tenant: TenantContext, body: z.output<typeof orderCalculateSchema>): Promise<OrderCalculation> {
    const shop = await this.shopOrFail(tenant, body.shopId, BadRequestException);
    if (!body.draft.lineItems.length) {
      const currency = body.draft.currency ?? shop.currencyCode;
      return { currency, lineItems: [], itemsCount: 0, subtotal: 0, discount: 0, shipping: 0, taxes: 0, taxesIncluded: false, total: 0, warnings: [] };
    }
    const data = await this.mutate<{ calculatedDraftOrder: ShopifyCalculated | null }>(tenant.tenantId, shop.id, DRAFT_CALCULATE, {
      input: toDraftInput(body.draft, body.draft.currency ?? shop.currencyCode),
    });
    if (!data.result.calculatedDraftOrder) throw new BadRequestException('Shopify no pudo calcular el pedido');
    return toCalculation(data.result.calculatedDraftOrder);
  }

  /** Crea el pedido en Shopify: un borrador que se completa al momento (pagado o con el pago pendiente). */
  async create(tenant: TenantContext, userId: number, body: z.output<typeof orderCreateSchema>): Promise<OrderCreateResult> {
    const shop = await this.shopOrFail(tenant, body.shopId, BadRequestException);
    if (!body.draft.lineItems.length) throw new BadRequestException('Agrega al menos un producto.');
    const input = toDraftInput(body.draft, body.draft.currency ?? shop.currencyCode);
    if (body.payment.kind === 'pending') input.paymentTerms = await this.paymentTerms(tenant.tenantId, shop.id, body.payment.terms);
    const created = await this.mutate<{ draftOrder: { id: string } | null }>(tenant.tenantId, shop.id, DRAFT_CREATE, { input });
    const draftId = created.result.draftOrder?.id;
    if (!draftId) throw new BadRequestException('Shopify no pudo crear el pedido');
    let result: OrderCreateResult;
    try {
      result = await this.completeDraft(tenant.tenantId, shop.id, draftId);
    } catch (error) {
      // Sin pedido, el borrador no queda suelto.
      await this.shopify.graphql(tenant.tenantId, shop.id, DRAFT_DELETE, { input: { id: draftId } }).catch(() => undefined);
      throw error;
    }
    await this.record(tenant, userId, shop.id, result.id, 'CREATE', { name: result.name, payment: body.payment, lines: body.draft.lineItems.length });
    return result;
  }

  /** Condiciones de pago de Shopify para dejar el pedido con el pago pendiente. */
  async paymentTerms(tenantId: number, shopId: number, terms: OrderPaymentTerms): Promise<Record<string, unknown>> {
    const { paymentTermsTemplates } = await this.call(() =>
      this.shopify.graphql<{ paymentTermsTemplates: { id: string; paymentTermsType: string; dueInDays: number | null }[] }>(tenantId, shopId, PAYMENT_TERMS_QUERY),
    );
    const template = termsTemplate(paymentTermsTemplates, terms);
    if (!template) throw new BadRequestException('Shopify no tiene esas condiciones de pago');
    return {
      paymentTermsTemplateId: template.id,
      // Los plazos en días se cuentan desde hoy.
      ...(template.paymentTermsType === 'NET' ? { paymentSchedules: [{ issuedAt: new Date().toISOString() }] } : {}),
    };
  }

  /** Completa un borrador: Shopify crea el pedido (pagado, o pendiente si el borrador tiene condiciones de pago). */
  async completeDraft(tenantId: number, shopId: number, draftGid: string): Promise<OrderCreateResult> {
    const done = await this.mutate<{ draftOrder: { order: { legacyResourceId: string; name: string } | null } | null }>(tenantId, shopId, DRAFT_COMPLETE, { id: draftGid });
    const order = done.result.draftOrder?.order;
    if (!order) throw new BadRequestException('Shopify no pudo completar el pedido');
    return { id: erpOrderId(shopId, orderGid(order.legacyResourceId)), name: order.name };
  }

  // ---------- internos ----------

  private async firstOrders(tenantId: number, shopId: number, query: string | null, need: number): Promise<{ nodes: ShopifyOrderListNode[]; count: number }> {
    const nodes: ShopifyOrderListNode[] = [];
    let after: string | null = null;
    let count = 0;
    const limit = Math.min(need, MAX_ORDERS_PER_SHOP);
    do {
      type Res = { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ShopifyOrderListNode[] }; ordersCount: { count: number } | null };
      const data: Res = await this.shopify.graphql<Res>(tenantId, shopId, ORDERS_QUERY, { first: Math.min(BATCH, limit - nodes.length), after, query });
      nodes.push(...data.orders.nodes);
      count = data.ordersCount?.count ?? nodes.length;
      after = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null;
    } while (after && nodes.length < limit);
    return { nodes, count };
  }

  private async shopifyql(tenantId: number, shopId: number, query: string): Promise<Record<string, string | null>[]> {
    const data = await this.shopify.graphql<{ shopifyqlQuery: { tableData: { rows: Record<string, string | null>[] } | null; parseErrors: string[] } }>(tenantId, shopId, SHOPIFYQL_QUERY, {
      query,
    });
    if (data.shopifyqlQuery.parseErrors.length) throw new Error(data.shopifyqlQuery.parseErrors.join(' '));
    return data.shopifyqlQuery.tableData?.rows ?? [];
  }

  private async customerErpId(tenantId: number, shopId: number, gid: string): Promise<number | null> {
    const [row] = await this.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.shopId, shopId), eq(customers.shopifyGid, gid)));
    return row?.id ?? null;
  }

  shopFailed(shop: ShopRow, error: unknown, missingScope: OrderShopRef[], failed: (OrderShopRef & { message: string })[], log: string) {
    const message = error instanceof Error ? error.message : String(error);
    if (isMissingScope(message)) missingScope.push(ref(shop));
    else {
      this.logger.warn(log, { shopId: shop.id, message });
      failed.push({ ...ref(shop), message });
    }
  }

  private async locate(tenant: TenantContext, id: string): Promise<{ shop: ShopRow; gid: string }> {
    const match = ORDER_ID_PATTERN.exec(id);
    if (!match) throw new NotFoundException(NOT_FOUND);
    const shop = await this.shopOrFail(tenant, Number(match[1]), NotFoundException);
    return { shop, gid: orderGid(match[2]!) };
  }

  async mutate<T = object>(tenantId: number, shopId: number, mutation: string, variables: Record<string, unknown>): Promise<MutationResult<T>> {
    const data = await this.call(() => this.shopify.graphql<MutationResult<T>>(tenantId, shopId, mutation, variables));
    const errors = data.result.userErrors;
    if (errors.length) {
      if (errors.some((e) => /order.*(?:does not exist|not found)/i.test(e.message))) throw new NotFoundException(NOT_FOUND);
      throw new BadRequestException([...new Set(errors.map((e) => translateOrderError(e.message)))].join(' '));
    }
    return data;
  }

  /** Sin permiso de pedidos, un mensaje que dice qué hacer. */
  async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Error && isMissingScope(error.message)) throw new BadRequestException(MISSING_SCOPE);
      throw error;
    }
  }

  async shopOrFail(tenant: TenantContext, shopId: number, NotFound: new (m: string) => HttpException): Promise<ShopRow> {
    const [shop] = await this.db.select(SHOP_FIELDS).from(shops).where(and(eq(shops.tenantId, tenant.tenantId), eq(shops.id, shopId)));
    if (!shop || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(shop.id))) throw new NotFound(NotFound === NotFoundException ? NOT_FOUND : 'La tienda no existe');
    if (shop.status !== 'installed') throw new BadRequestException('La tienda no está conectada a Shopify');
    return shop;
  }

  /** Las tiendas conectadas que ve el usuario (o solo la de la URL). */
  async shopsFor(tenant: TenantContext, handle: string | undefined): Promise<ShopRow[]> {
    const rows = await this.db
      .select(SHOP_FIELDS)
      .from(shops)
      .where(and(eq(shops.tenantId, tenant.tenantId), handle ? eq(shops.handle, handle) : undefined))
      .orderBy(asc(shops.id));
    const visible = rows.filter((s) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(s.id));
    if (handle && !visible.length) throw new NotFoundException('Tienda no encontrada');
    return visible.filter((s) => s.status === 'installed');
  }

  record(tenant: TenantContext, userId: number, shopId: number, id: string, action: string, changes: Record<string, unknown>, entityType: 'Order' | 'DraftOrder' = 'Order') {
    return this.audit.record({
      tenantId: tenant.tenantId,
      shopId,
      userId,
      source: 'ERP_USER',
      entityType,
      entityId: Number(ORDER_ID_PATTERN.exec(id)?.[2]),
      action,
      changes: { ...changes, [entityType === 'Order' ? 'orderId' : 'draftOrderId']: id },
    });
  }
}

const SHOP_FIELDS = {
  id: shops.id,
  name: shops.name,
  status: shops.status,
  currencyCode: shops.currencyCode,
  ianaTimezone: shops.ianaTimezone,
  myshopifyDomain: shops.myshopifyDomain,
};

export const ref = (shop: ShopRow): OrderShopRef => ({ id: shop.id, name: shop.name });
