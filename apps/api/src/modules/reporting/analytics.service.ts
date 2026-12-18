import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type AnalyticsDashboard, type AnalyticsQuery, type GrowthShopRef, growthRangeQuery } from '@erp/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { shops } from '../shops/shops.schema.js';
import { type AnalyticsQueries, analyticsQueries, buildDashboard, parseShopAnalytics, type Row, type ShopAnalytics } from './analytics.queries.js';

/** Shopify actualiza estos informes cada pocos minutos: no hace falta consultarlos en cada visita. */
const CACHE_MS = 5 * 60_000;
/** Consultas a la vez por tienda (para no chocar con el límite de la API de Shopify). */
const CONCURRENCY = 6;

export const ANALYTICS_SHOPIFYQL = `#graphql
  query AnalyticsShopifyql($query: String!) {
    shopifyqlQuery(query: $query) {
      tableData { rows }
      parseErrors
    }
  }
`;
type Response = { shopifyqlQuery: { tableData: { rows: Row[] } | null; parseErrors: string[] } | null };

type ShopRow = { id: number; name: string; currencyCode: string; ianaTimezone: string | null };

const isMissingScope = (message: string) => /read_reports|access denied/i.test(message);

/** AAAA-MM-DD de hoy en una zona horaria. */
const todayIn = (timeZone: string | null) => new Intl.DateTimeFormat('en-CA', { timeZone: timeZone ?? 'UTC' }).format(new Date());

/**
 * Informes y estadísticas: el panel de control leído en vivo de Shopify con ShopifyQL (no se guarda en la base).
 * Con "Todas las tiendas" se suman las conectadas que comparten moneda.
 */
@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);
  private readonly cache = new Map<string, { at: number; data: ShopAnalytics }>();

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly shopify: ShopifyConnectionService,
  ) {}

  async dashboard(tenant: TenantContext, query: AnalyticsQuery): Promise<AnalyticsDashboard> {
    const list = await this.shopsFor(tenant, query.shop);
    const included: { shop: ShopRow; data: ShopAnalytics }[] = [];
    const missingScope: GrowthShopRef[] = [];
    const failed: AnalyticsDashboard['shops']['failed'] = [];
    await Promise.all(
      list.map(async (shop) => {
        try {
          included.push({ shop, data: await this.shopData(tenant.tenantId, shop.id, query.range) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (isMissingScope(message)) missingScope.push(ref(shop));
          else {
            this.logger.warn('No se pudo leer el panel de Shopify', { shopId: shop.id, message });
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
    const zones = new Set(counted.map((x) => x.shop.ianaTimezone));
    const timezone = zones.size === 1 ? ([...zones][0] ?? null) : null;

    return {
      range: query.range,
      granularity: growthRangeQuery(query.range).granularity,
      currency,
      timezone,
      shops: { included: counted.map((x) => ref(x.shop)), missingScope, otherCurrency: included.filter((x) => x.shop.currencyCode !== currency).map((x) => ref(x.shop)), failed },
      ...buildDashboard(
        counted.map((x) => x.data),
        todayIn(timezone ?? counted[0]?.shop.ianaTimezone ?? null),
      ),
    };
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

  private async shopData(tenantId: number, shopId: number, range: AnalyticsQuery['range']): Promise<ShopAnalytics> {
    const key = `${shopId}|${range}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;

    const queries = analyticsQueries(range);
    const names = Object.keys(queries) as (keyof AnalyticsQueries)[];
    const rows = {} as Record<keyof AnalyticsQueries, Row[]>;
    let next = 0;
    const worker = async () => {
      while (next < names.length) {
        const name = names[next++]!;
        const r = await this.shopify.graphql<Response>(tenantId, shopId, ANALYTICS_SHOPIFYQL, { query: queries[name] });
        const result = r.shopifyqlQuery;
        if (result?.parseErrors.length) throw new Error(`ShopifyQL (${name}): ${result.parseErrors[0]}`);
        rows[name] = result?.tableData?.rows ?? [];
      }
    };
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    const data = parseShopAnalytics(range, rows);

    for (const [k, v] of this.cache) if (Date.now() - v.at >= CACHE_MS) this.cache.delete(k);
    this.cache.set(key, { at: Date.now(), data });
    return data;
  }
}

const ref = (shop: ShopRow): GrowthShopRef => ({ id: shop.id, name: shop.name });
