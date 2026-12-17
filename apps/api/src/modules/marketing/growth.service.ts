import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type GrowthOverview, type GrowthQuery, type GrowthShopRef, growthRangeQuery } from '@erp/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { shops } from '../shops/shops.schema.js';
import {
  type GrowthQueries,
  growthQueries,
  mergeShopGrowth,
  parseShopGrowth,
  rowsOf,
  SHOPIFYQL_QUERY,
  type ShopGrowth,
  type ShopifyqlResponse,
  sortByWeight,
} from './growth.queries.js';

/** Shopify actualiza estos informes cada pocos minutos: no hace falta consultarlos en cada visita. */
const CACHE_MS = 5 * 60_000;

type ShopRow = { id: number; name: string; currencyCode: string; ianaTimezone: string | null };

/** Sin el permiso read_reports Shopify responde "Access denied ... read_reports". */
const isMissingScope = (message: string) => /read_reports|access denied/i.test(message);

/**
 * Crecimiento: atribución de marketing leída en vivo de Shopify con ShopifyQL (no se guarda en la base).
 * Con "Todas las tiendas" se suman las conectadas que comparten moneda.
 */
@Injectable()
export class GrowthService {
  private readonly logger = new Logger(GrowthService.name);
  private readonly cache = new Map<string, { at: number; data: ShopGrowth }>();

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly shopify: ShopifyConnectionService,
  ) {}

  async overview(tenant: TenantContext, query: GrowthQuery): Promise<GrowthOverview> {
    const list = await this.shopsFor(tenant, query.shop);
    const included: { shop: ShopRow; data: ShopGrowth }[] = [];
    const missingScope: GrowthShopRef[] = [];
    const failed: GrowthOverview['shops']['failed'] = [];

    await Promise.all(
      list.map(async (shop) => {
        try {
          included.push({ shop, data: await this.shopGrowth(tenant.tenantId, shop.id, query) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (isMissingScope(message)) missingScope.push(ref(shop));
          else {
            this.logger.warn('ShopifyQL falló', { shopId: shop.id, message });
            failed.push({ ...ref(shop), message });
          }
        }
      }),
    );

    // La moneda con más tiendas (a igualdad, la de la primera); las demás no se suman.
    included.sort((a, b) => a.shop.id - b.shop.id);
    const byCurrency = new Map<string, number>();
    for (const { shop } of included) byCurrency.set(shop.currencyCode, (byCurrency.get(shop.currencyCode) ?? 0) + 1);
    const currency = [...byCurrency.entries()].reduce<[string, number] | null>((best, e) => (!best || e[1] > best[1] ? e : best), null)?.[0] ?? null;
    const counted = included.filter((x) => x.shop.currencyCode === currency);
    const otherCurrency = included.filter((x) => x.shop.currencyCode !== currency).map((x) => ref(x.shop));

    const data = counted.length ? mergeShopGrowth(counted.map((x) => x.data)) : { series: [], previousOrders: 0, traffic: [], channels: [] };
    const zones = new Set(counted.map((x) => x.shop.ianaTimezone));
    const sum = (f: (p: ShopGrowth['series'][number]) => number) => Math.round(data.series.reduce((s, p) => s + f(p), 0) * 100) / 100;

    return {
      range: query.range,
      model: query.model,
      granularity: growthRangeQuery(query.range).granularity,
      currency,
      timezone: zones.size === 1 ? ([...zones][0] ?? null) : null,
      shops: { included: counted.map((x) => ref(x.shop)), missingScope, otherCurrency, failed },
      sales: {
        total: sum((p) => p.sales),
        previousTotal: sum((p) => p.previousSales),
        orders: sum((p) => p.orders),
        previousOrders: data.previousOrders,
        series: data.series,
      },
      sessions: {
        total: data.traffic.reduce((s, t) => s + t.sessions, 0),
        previousTotal: data.traffic.reduce((s, t) => s + t.previousSessions, 0),
      },
      traffic: sortByWeight(data.traffic),
      channels: sortByWeight(data.channels),
    };
  }

  /** Las tiendas conectadas que ve el usuario (o solo la de la URL). */
  private async shopsFor(tenant: TenantContext, handle: string | undefined): Promise<ShopRow[]> {
    const rows = await this.db
      .select({ id: shops.id, name: shops.name, handle: shops.handle, status: shops.status, currencyCode: shops.currencyCode, ianaTimezone: shops.ianaTimezone })
      .from(shops)
      .where(and(eq(shops.tenantId, tenant.tenantId), handle ? eq(shops.handle, handle) : undefined))
      .orderBy(asc(shops.id));
    const visible = rows.filter((s) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(s.id));
    if (handle && !visible.length) throw new NotFoundException('Tienda no encontrada');
    return visible.filter((s) => s.status === 'installed');
  }

  private async shopGrowth(tenantId: number, shopId: number, query: GrowthQuery): Promise<ShopGrowth> {
    const key = `${shopId}|${query.range}|${query.model}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

    const queries = growthQueries(query.range, query.model);
    const names = Object.keys(queries) as (keyof GrowthQueries)[];
    const results = await Promise.all(
      names.map((name) => this.shopify.graphql<ShopifyqlResponse>(tenantId, shopId, SHOPIFYQL_QUERY, { query: queries[name] }).then(rowsOf)),
    );
    const data = parseShopGrowth(query.range, query.model, Object.fromEntries(names.map((n, i) => [n, results[i]!])) as Record<keyof GrowthQueries, ReturnType<typeof rowsOf>>);

    for (const [k, v] of this.cache) if (Date.now() - v.at >= CACHE_MS) this.cache.delete(k);
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }
}

const ref = (shop: ShopRow): GrowthShopRef => ({ id: shop.id, name: shop.name });
