import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { type AnalyticsDashboard, type AnalyticsQuery, type AnalyticsSummary, type GrowthShopRef, growthRangeQuery, type LiveQuery, type LiveView } from '@erp/contracts';
import { and, asc, eq } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { shops } from '../shops/shops.schema.js';
import { analyticsQueries, buildDashboard, buildSummary, parseShopAnalytics, parseShopSummary, type Row, summaryQueries } from './analytics.queries.js';
import { buildLive, liveQueries, parseShopLive } from './live.queries.js';

/** Shopify actualiza estos informes cada pocos minutos: no hace falta consultarlos en cada visita. */
const CACHE_MS = 5 * 60_000;
/** La vista en tiempo real se refresca seguido: medio minuto alcanza para no repetir consultas entre pestañas. */
const LIVE_CACHE_MS = 30_000;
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
  private readonly cache = new Map<string, { at: number; ttl: number; data: unknown }>();

  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly shopify: ShopifyConnectionService,
  ) {}

  async dashboard(tenant: TenantContext, query: AnalyticsQuery): Promise<AnalyticsDashboard> {
    const r = await this.collect(tenant, query.shop, (shop) =>
      this.cached(`${shop.id}|${query.range}`, CACHE_MS, async () => parseShopAnalytics(query.range, await this.run(tenant.tenantId, shop.id, analyticsQueries(query.range)))),
    );
    return {
      range: query.range,
      granularity: growthRangeQuery(query.range).granularity,
      currency: r.currency,
      timezone: r.timezone,
      shops: r.shops,
      ...buildDashboard(r.data, todayIn(r.timezone ?? r.firstZone)),
    };
  }

  /** Resumen del inicio: ventas, pedidos, sesiones, conversión y productos más vendidos (3 consultas por tienda). */
  async summary(tenant: TenantContext, query: AnalyticsQuery): Promise<AnalyticsSummary> {
    const r = await this.collect(tenant, query.shop, (shop) =>
      this.cached(`${shop.id}|summary|${query.range}`, CACHE_MS, async () => parseShopSummary(query.range, await this.run(tenant.tenantId, shop.id, summaryQueries(query.range)))),
    );
    return {
      range: query.range,
      granularity: growthRangeQuery(query.range).granularity,
      currency: r.currency,
      timezone: r.timezone,
      shops: r.shops,
      ...buildSummary(r.data),
    };
  }

  /** Vista en tiempo real: visitantes y comportamiento de los últimos minutos, y lo de hoy. */
  async live(tenant: TenantContext, query: LiveQuery): Promise<LiveView> {
    const r = await this.collect(tenant, query.shop, (shop) =>
      this.cached(`${shop.id}|live`, LIVE_CACHE_MS, async () => parseShopLive(await this.run(tenant.tenantId, shop.id, liveQueries()))),
    );
    return { at: new Date().toISOString(), currency: r.currency, timezone: r.timezone, shops: r.shops, ...buildLive(r.data) };
  }

  /**
   * Lee cada tienda conectada (o la de la URL) y separa las que fallan o no tienen el permiso.
   * Se suman solo las de la moneda con más tiendas (a igualdad, la de la primera).
   */
  private async collect<T>(tenant: TenantContext, handle: string | undefined, load: (shop: ShopRow) => Promise<T>) {
    const list = await this.shopsFor(tenant, handle);
    const included: { shop: ShopRow; data: T }[] = [];
    const missingScope: GrowthShopRef[] = [];
    const failed: AnalyticsDashboard['shops']['failed'] = [];
    await Promise.all(
      list.map(async (shop) => {
        try {
          included.push({ shop, data: await load(shop) });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (isMissingScope(message)) missingScope.push(ref(shop));
          else {
            this.logger.warn('No se pudieron leer las estadísticas de Shopify', { shopId: shop.id, message });
            failed.push({ ...ref(shop), message });
          }
        }
      }),
    );

    included.sort((a, b) => a.shop.id - b.shop.id);
    const byCurrency = new Map<string, number>();
    for (const { shop } of included) byCurrency.set(shop.currencyCode, (byCurrency.get(shop.currencyCode) ?? 0) + 1);
    const currency = [...byCurrency.entries()].reduce<[string, number] | null>((best, e) => (!best || e[1] > best[1] ? e : best), null)?.[0] ?? null;
    const counted = included.filter((x) => x.shop.currencyCode === currency);
    const zones = new Set(counted.map((x) => x.shop.ianaTimezone));
    return {
      currency,
      timezone: zones.size === 1 ? ([...zones][0] ?? null) : null,
      firstZone: counted[0]?.shop.ianaTimezone ?? null,
      shops: { included: counted.map((x) => ref(x.shop)), missingScope, otherCurrency: included.filter((x) => x.shop.currencyCode !== currency).map((x) => ref(x.shop)), failed },
      data: counted.map((x) => x.data),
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

  /** Lo guardado si es reciente; si no, se vuelve a leer de Shopify. */
  private async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < hit.ttl) return hit.data as T;
    const data = await load();
    for (const [k, v] of this.cache) if (Date.now() - v.at >= v.ttl) this.cache.delete(k);
    this.cache.set(key, { at: Date.now(), ttl, data });
    return data;
  }

  /** Ejecuta un grupo de consultas ShopifyQL en una tienda (unas cuantas a la vez). */
  private async run<K extends string>(tenantId: number, shopId: number, queries: Record<K, string>): Promise<Record<K, Row[]>> {
    const names = Object.keys(queries) as K[];
    const rows = {} as Record<K, Row[]>;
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
    return rows;
  }
}

const ref = (shop: ShopRow): GrowthShopRef => ({ id: shop.id, name: shop.name });
