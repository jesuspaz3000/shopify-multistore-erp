import { BadRequestException, HttpException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  DISCOUNT_ID_PATTERN,
  type DiscountBulkInput,
  type DiscountBulkResult,
  type DiscountInputOutput,
  type DiscountListItem,
  type DiscountLookupItem,
  type DiscountLookupQuery,
  type DiscountResponse,
  type DiscountShopRef,
  type DiscountsPage,
  type DiscountsQuery,
  discountCreateSchema,
  discountUpdateSchema,
  paginated,
} from '@erp/contracts';
import { and, asc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { DB, type Database } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { shops } from '../shops/shops.schema.js';
import {
  actionMutation,
  createMutation,
  DISCOUNT_QUERY,
  DISCOUNTS_QUERY,
  type DiscountUserErrors,
  inputFromShopify,
  LOOKUP_QUERIES,
  methodOf,
  type ShopifyDiscountNode,
  type ShopifyProduct,
  toErpId,
  toListItem,
  toShopifyGid,
  toShopifyInput,
  typeOf,
  updateMutation,
} from './discounts.queries.js';

type ShopRow = { id: number; name: string; currencyCode: string; ianaTimezone: string | null };
type Page<T> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] };
type MutationResult = { result: { node?: { id: string } | null; userErrors: DiscountUserErrors } };

const NOT_FOUND = 'Descuento no encontrado';
/** Hasta 1000 descuentos por tienda (10 consultas). */
const MAX_PAGES = 10;

const isMissingScope = (message: string) => /read_discounts|write_discounts|access denied/i.test(message);
const MISSING_SCOPE =
  'La app de Shopify aún no tiene permiso para los descuentos de esta tienda. Agrega read_discounts y write_discounts en Shopify Dev y pulsa Actualizar en Configuración → Tiendas.';

/** Mensajes de Shopify más comunes, en español. */
const TRANSLATIONS: [RegExp, string][] = [
  [/code must be unique|has already been taken/i, 'Ya existe un descuento con ese código. Usa otro.'],
  [/ends at needs to be after starts_at|end date.*after/i, 'La fecha de finalización debe ser posterior a la de inicio.'],
  [/title can't be blank/i, 'Escribe el título.'],
  [/code can't be blank/i, 'Escribe el código de descuento.'],
  [/exceeded the maximum number of active automatic discounts|maximum.*automatic/i, 'La tienda ya tiene el máximo de descuentos automáticos activos que permite Shopify.'],
];
const translate = (message: string) => TRANSLATIONS.find(([re]) => re.test(message))?.[1] ?? message;

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/**
 * Descuentos (Shopify > Descuentos). Viven solo en Shopify: el ERP los lee y los guarda directamente allí, así los
 * cambios hechos en cualquiera de los dos lados se ven al momento y Shopify valida cada cambio al guardarlo.
 */
@Injectable()
export class DiscountsService {
  private readonly logger = new Logger(DiscountsService.name);

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly shopify: ShopifyConnectionService,
    private readonly audit: AuditService,
  ) {}

  async list(tenant: TenantContext, query: DiscountsQuery): Promise<DiscountsPage> {
    const list = await this.shopsFor(tenant, query.shop);
    const items: DiscountListItem[] = [];
    const missingScope: DiscountShopRef[] = [];
    const failed: DiscountsPage['failed'] = [];
    await Promise.all(
      list.map(async (shop) => {
        try {
          const nodes = await this.allNodes(tenant.tenantId, shop.id);
          items.push(...nodes.map((n) => toListItem(ref(shop), n)));
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (isMissingScope(message)) missingScope.push(ref(shop));
          else {
            this.logger.warn('No se pudieron leer los descuentos', { shopId: shop.id, message });
            failed.push({ ...ref(shop), message });
          }
        }
      }),
    );
    const q = query.q ? plain(query.q) : null;
    const filtered = items
      .filter((d) => query.status === 'all' || d.status === query.status.toUpperCase())
      .filter((d) => !q || plain(`${d.title} ${d.summary}`).includes(q))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    const page = filtered.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    return { ...paginated(page, filtered.length, query), missingScope, failed };
  }

  async get(tenant: TenantContext, id: string): Promise<DiscountResponse> {
    const { shop, node } = await this.find(tenant, id);
    const d = node.discount;
    const discount = inputFromShopify(d);
    return {
      id: toErpId(shop.id, node),
      shop: { ...ref(shop), currency: shop.currencyCode, timezone: shop.ianaTimezone },
      type: typeOf(d),
      status: d.status,
      summary: d.summary ?? d.appDiscountType?.title ?? '',
      usageCount: d.asyncUsageCount,
      totalSales: d.totalSales ? { amount: Number(d.totalSales.amount), currency: d.totalSales.currencyCode } : null,
      codesCount: d.codesCount?.count ?? (methodOf(d) === 'CODE' ? 1 : 0),
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      editable: discount !== null,
      // Los de apps: lo común, para mostrarlo (no se pueden guardar desde el ERP).
      discount: discount ?? {
        method: methodOf(d),
        code: d.codes?.nodes[0]?.code ?? '',
        title: d.title,
        details: { type: 'ORDER', value: { kind: 'PERCENTAGE', percentage: 0 }, minimum: { kind: 'NONE' } },
        eligibility: { kind: 'OTHER' },
        combinesWith: { product: d.combinesWith.productDiscounts, order: d.combinesWith.orderDiscounts, shipping: d.combinesWith.shippingDiscounts },
        usageLimit: d.usageLimit ?? null,
        oncePerCustomer: d.appliesOncePerCustomer ?? false,
        startsAt: d.startsAt,
        endsAt: d.endsAt,
        tags: d.tags,
      },
    };
  }

  async create(tenant: TenantContext, userId: number, body: z.output<typeof discountCreateSchema>): Promise<DiscountResponse> {
    const shop = await this.shopOrFail(tenant, body.shopId, BadRequestException);
    const input = body.discount;
    const { result } = await this.mutate(tenant.tenantId, shop.id, createMutation(input.method, input.details.type), {
      input: toShopifyInput(input, null),
    });
    const id = `${shop.id}-${input.method === 'CODE' ? 'c' : 'a'}${result.node!.id.split('/').pop()}`;
    await this.record(tenant, userId, shop.id, id, 'CREATE', { new: summaryOf(input) });
    return this.get(tenant, id);
  }

  async update(tenant: TenantContext, userId: number, id: string, body: z.output<typeof discountUpdateSchema>): Promise<DiscountResponse> {
    const { shop, node } = await this.find(tenant, id);
    const current = inputFromShopify(node.discount);
    if (!current) throw new BadRequestException('Este descuento lo creó una app: solo se puede editar desde esa app');
    const input = body.discount;
    if (input.method !== current.method || input.details.type !== current.details.type) {
      throw new BadRequestException('No se puede cambiar el método ni el tipo de un descuento existente');
    }
    await this.mutate(tenant.tenantId, shop.id, updateMutation(input.method, input.details.type), { id: node.id, input: toShopifyInput(input, current) });
    await this.record(tenant, userId, shop.id, id, 'UPDATE', { old: summaryOf(current), new: summaryOf(input) });
    return this.get(tenant, id);
  }

  /** Activar, desactivar o eliminar varios. Sigue con los demás si uno falla. */
  async bulk(tenant: TenantContext, userId: number, body: DiscountBulkInput): Promise<DiscountBulkResult> {
    const result: DiscountBulkResult = { affected: 0, failed: [] };
    for (const id of body.ids) {
      try {
        const { shop, kind, gid } = await this.locate(tenant, id);
        await this.mutate(tenant.tenantId, shop.id, actionMutation(kind === 'c' ? 'CODE' : 'AUTOMATIC', body.action), { id: gid });
        await this.record(tenant, userId, shop.id, id, body.action === 'DELETE' ? 'DELETE' : body.action, {});
        result.affected++;
      } catch (error) {
        result.failed.push({ id, message: error instanceof Error ? error.message : String(error) });
      }
    }
    return result;
  }

  /** Productos, colecciones, clientes o segmentos de la tienda para elegir en el formulario. */
  async lookup(tenant: TenantContext, query: DiscountLookupQuery): Promise<DiscountLookupItem[]> {
    const shop = await this.shopOrFail(tenant, query.shopId, BadRequestException);
    const q = query.q.replace(/["\\]/g, ' ').trim();
    const search = !q ? null : query.kind === 'collections' ? `title:*${q}*` : query.kind === 'segments' ? `name:*${q}*` : q;
    const data = await this.call(() =>
      this.shopify.graphql<Record<string, { nodes: Record<string, unknown>[] }>>(tenant.tenantId, shop.id, LOOKUP_QUERIES[query.kind], { q: search }),
    );
    const nodes = Object.values(data)[0]?.nodes ?? [];
    switch (query.kind) {
      case 'products':
        return (nodes as (ShopifyProduct & { variants: { nodes: { id: string; title: string }[] } })[]).map((p) => ({
          id: p.id,
          title: p.title,
          subtitle: null,
          image: p.featuredMedia?.preview?.image?.url ?? null,
          totalVariants: p.variantsCount?.count ?? 0,
          variants: (p.variantsCount?.count ?? 0) > 1 ? p.variants.nodes : [],
        }));
      case 'collections':
        return (nodes as { id: string; title: string; image: { url: string } | null; productsCount: { count: number } | null }[]).map((c) => ({
          id: c.id,
          title: c.title,
          subtitle: null,
          image: c.image?.url ?? null,
          productsCount: c.productsCount?.count ?? 0,
        }));
      case 'customers':
        return (nodes as { id: string; displayName: string; defaultEmailAddress: { emailAddress: string } | null }[]).map((c) => ({
          id: c.id,
          title: c.displayName,
          subtitle: c.defaultEmailAddress?.emailAddress ?? null,
          image: null,
        }));
      default:
        return (nodes as { id: string; name: string }[]).map((s) => ({ id: s.id, title: s.name, subtitle: null, image: null }));
    }
  }

  // ---------- internos ----------

  private async allNodes(tenantId: number, shopId: number): Promise<ShopifyDiscountNode[]> {
    const nodes: ShopifyDiscountNode[] = [];
    let after: string | null = null;
    for (let i = 0; i < MAX_PAGES; i++) {
      const { discountNodes: page }: { discountNodes: Page<ShopifyDiscountNode> } = await this.shopify.graphql<{ discountNodes: Page<ShopifyDiscountNode> }>(
        tenantId,
        shopId,
        DISCOUNTS_QUERY,
        { after },
      );
      nodes.push(...page.nodes);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      if (!after) break;
    }
    return nodes;
  }

  private async locate(tenant: TenantContext, id: string): Promise<{ shop: ShopRow; kind: 'c' | 'a'; gid: string }> {
    const match = DISCOUNT_ID_PATTERN.exec(id);
    if (!match) throw new NotFoundException(NOT_FOUND);
    const shop = await this.shopOrFail(tenant, Number(match[1]), NotFoundException);
    const kind = match[2] as 'c' | 'a';
    return { shop, kind, gid: toShopifyGid(kind, match[3]!) };
  }

  private async find(tenant: TenantContext, id: string): Promise<{ shop: ShopRow; node: ShopifyDiscountNode }> {
    const { shop, gid } = await this.locate(tenant, id);
    const { discountNode } = await this.call(() =>
      this.shopify.graphql<{ discountNode: ShopifyDiscountNode | null }>(tenant.tenantId, shop.id, DISCOUNT_QUERY, { id: gid }),
    );
    if (!discountNode) throw new NotFoundException(NOT_FOUND);
    return { shop, node: discountNode };
  }

  private async mutate(tenantId: number, shopId: number, mutation: string, variables: Record<string, unknown>): Promise<MutationResult> {
    const data = await this.call(() => this.shopify.graphql<MutationResult>(tenantId, shopId, mutation, variables));
    const errors = data.result.userErrors;
    if (errors.length) {
      if (errors.some((e) => /does not exist|not found/i.test(e.message))) throw new NotFoundException(NOT_FOUND);
      throw new BadRequestException([...new Set(errors.map((e) => translate(e.message)))].join(' '));
    }
    return data;
  }

  /** Sin permiso de descuentos, un mensaje que dice qué hacer. */
  private async call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof Error && isMissingScope(error.message)) throw new BadRequestException(MISSING_SCOPE);
      throw error;
    }
  }

  private async shopOrFail(tenant: TenantContext, shopId: number, NotFound: new (m: string) => HttpException): Promise<ShopRow> {
    const [shop] = await this.db
      .select({ id: shops.id, name: shops.name, status: shops.status, currencyCode: shops.currencyCode, ianaTimezone: shops.ianaTimezone })
      .from(shops)
      .where(and(eq(shops.tenantId, tenant.tenantId), eq(shops.id, shopId)));
    if (!shop || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(shop.id))) throw new NotFound(NotFound === NotFoundException ? NOT_FOUND : 'La tienda no existe');
    if (shop.status !== 'installed') throw new BadRequestException('La tienda no está conectada a Shopify');
    return shop;
  }

  /** Las tiendas conectadas que ve el usuario (o solo la de la URL). */
  private async shopsFor(tenant: TenantContext, handle: string | undefined): Promise<ShopRow[]> {
    const rows = await this.db
      .select({ id: shops.id, name: shops.name, status: shops.status, currencyCode: shops.currencyCode, ianaTimezone: shops.ianaTimezone })
      .from(shops)
      .where(and(eq(shops.tenantId, tenant.tenantId), handle ? eq(shops.handle, handle) : undefined))
      .orderBy(asc(shops.id));
    const visible = rows.filter((s) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(s.id));
    if (handle && !visible.length) throw new NotFoundException('Tienda no encontrada');
    return visible.filter((s) => s.status === 'installed');
  }

  private record(tenant: TenantContext, userId: number, shopId: number, id: string, action: string, changes: Record<string, unknown>) {
    return this.audit.record({
      tenantId: tenant.tenantId,
      shopId,
      userId,
      source: 'ERP_USER',
      entityType: 'Discount',
      entityId: Number(DISCOUNT_ID_PATTERN.exec(id)?.[3]),
      action,
      changes: { ...changes, discountId: id },
    });
  }
}

const ref = (shop: ShopRow): DiscountShopRef => ({ id: shop.id, name: shop.name });

/** Lo que se guarda en la auditoría (sin las listas largas). */
const summaryOf = (d: DiscountInputOutput) => ({
  method: d.method,
  type: d.details.type,
  code: d.code || undefined,
  title: d.title || undefined,
  startsAt: d.startsAt,
  endsAt: d.endsAt,
});
