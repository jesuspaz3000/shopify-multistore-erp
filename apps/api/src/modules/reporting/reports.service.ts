import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type {
  ExplorationDetail,
  ExplorationInput,
  ReportAdhocRun,
  ReportListItem,
  ReportPeriod,
  ReportResult,
  ReportRunQuery,
  ReportShopRef,
} from '@erp/contracts';
import { getShopifyqlCurrency } from '@erp/contracts';
import { and, asc, eq, sql } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import { isUniqueViolation } from '../../shared/database/pg-errors.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { users } from '../identity/identity.schema.js';
import { hasPermission } from '../identity/index.js';
import { ShopifyConnectionService } from '../shopify/index.js';
import { shops } from '../shops/shops.schema.js';
import { type CatalogReport, REPORTS, REPORTS_BY_KEY } from './reports.catalog.js';
import { parseReportTable, resolveReportQuery, translateParseError } from './reports.queries.js';
import { reportExplorations, reportUserStates } from './reports.schema.js';

export const REPORT_SHOPIFYQL = `#graphql
  query ReportShopifyql($query: String!) {
    shopifyqlQuery(query: $query) {
      tableData { columns { name dataType displayName } rows }
      parseErrors
      parseWarnings
    }
  }
`;
type Response = {
  shopifyqlQuery: {
    tableData: { columns: { name: string; dataType: string; displayName: string }[]; rows: Record<string, unknown>[] } | null;
    parseErrors: string[];
    parseWarnings: string[];
  } | null;
};

type ShopRow = ReportShopRef & { currencyCode: string; ianaTimezone: string | null };
type Exploration = typeof reportExplorations.$inferSelect & { creator: string | null };

const explorationKey = (id: number) => `e-${id}`;
const explorationId = (key: string) => (/^e-(\d{1,15})$/.exec(key) ? Number(key.slice(2)) : null);
const isMissingScope = (message: string) => /read_reports|access denied/i.test(message);

/**
 * Informes: los predeterminados (catálogo) y las exploraciones guardadas. Se ejecutan en vivo con ShopifyQL
 * en UNA tienda (la de la URL o, con "Todas las tiendas", la primera conectada que ve el usuario).
 */
@Injectable()
export class ReportsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly shopify: ShopifyConnectionService,
    private readonly audit: AuditService,
  ) {}

  async list(tenant: TenantContext, userId: number): Promise<ReportListItem[]> {
    const [explorations, states] = await Promise.all([this.explorations(tenant.tenantId), this.states(tenant.tenantId, userId)]);
    const state = (key: string) => states.get(key) ?? { pinned: false, lastViewedAt: null };
    const builtIn = REPORTS.map(
      (r): ReportListItem => ({ key: r.key, name: r.name, category: r.category, createdBy: 'Shopify', kind: 'shopify', href: r.href ?? null, ...state(r.key) }),
    );
    const custom = explorations.map(
      (e): ReportListItem => ({
        key: explorationKey(e.id),
        name: e.name,
        category: 'custom',
        createdBy: e.creator ?? 'Usuario eliminado',
        kind: 'exploration',
        href: null,
        ...state(explorationKey(e.id)),
      }),
    );
    return [...custom, ...builtIn];
  }

  /** Ejecuta un informe (o exploración guardada) y lo marca como consultado por el usuario. */
  async run(tenant: TenantContext, userId: number, key: string, params: ReportRunQuery): Promise<ReportResult> {
    const report = await this.resolve(tenant.tenantId, key);
    // Cuenta como consultado aunque Shopify falle (como en Shopify: lo abriste).
    await this.touch(tenant.tenantId, userId, key);
    const shop = await this.pickShop(tenant, params.shop);
    // Las exploraciones se ejecutan tal cual las guardó el equipo; los de Shopify con el periodo elegido.
    const query = report.kind === 'exploration' ? report.query : resolveReportQuery(report, params.range, params.compare);
    const result = await this.execute(tenant, shop, query);
    const states = await this.states(tenant.tenantId, userId, key);
    return {
      ...result,
      key,
      name: report.name,
      category: report.category,
      kind: report.kind,
      createdBy: report.createdBy,
      pinned: states.get(key)?.pinned ?? false,
    };
  }

  /** Exploración sin guardar: la consulta tal cual. */
  async runAdhoc(tenant: TenantContext, input: ReportAdhocRun): Promise<ReportResult> {
    const shop = await this.pickShop(tenant, input.shop);
    const result = await this.execute(tenant, shop, input.query);
    return { ...result, key: null, name: 'Exploración', category: 'custom', kind: 'exploration', createdBy: '', pinned: false };
  }

  async pin(tenant: TenantContext, userId: number, key: string, pinned: boolean): Promise<void> {
    await this.resolve(tenant.tenantId, key);
    await this.db
      .insert(reportUserStates)
      .values({ tenantId: tenant.tenantId, userId, reportKey: key, pinned })
      .onConflictDoUpdate({ target: [reportUserStates.tenantId, reportUserStates.userId, reportUserStates.reportKey], set: { pinned } });
  }

  async exploration(tenant: TenantContext, userId: number, key: string): Promise<ExplorationDetail> {
    const id = explorationId(key);
    const row = id ? (await this.explorations(tenant.tenantId, id))[0] : undefined;
    if (!row) throw new NotFoundException('Informe no encontrado');
    return {
      key,
      name: row.name,
      query: row.query,
      createdBy: row.creator ?? 'Usuario eliminado',
      canEdit: row.createdByUserId === userId || hasPermission(tenant.permissions, 'settings:manage'),
    };
  }

  async createExploration(tenant: TenantContext, userId: number, input: ExplorationInput): Promise<{ key: string }> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(reportExplorations)
        .values({ tenantId: tenant.tenantId, name: input.name, query: input.query, createdByUserId: userId })
        .onConflictDoNothing()
        .returning({ id: reportExplorations.id });
      if (!row) throw new ConflictException(`Ya hay un informe llamado "${input.name}"`);
      await this.log(tenant, userId, row.id, 'CREATE', { name: input.name, query: input.query }, tx);
      return { key: explorationKey(row.id) };
    });
  }

  async updateExploration(tenant: TenantContext, userId: number, key: string, input: ExplorationInput): Promise<{ key: string }> {
    const current = await this.ownExploration(tenant, userId, key);
    try {
      await this.db.transaction(async (tx) => {
        await tx
          .update(reportExplorations)
          .set({ name: input.name, query: input.query })
          .where(and(eq(reportExplorations.tenantId, tenant.tenantId), eq(reportExplorations.id, current.id)));
        await this.log(tenant, userId, current.id, 'UPDATE', { name: [current.name, input.name], query: [current.query, input.query] }, tx);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException(`Ya hay un informe llamado "${input.name}"`);
      throw error;
    }
    return { key };
  }

  async deleteExploration(tenant: TenantContext, userId: number, key: string): Promise<void> {
    const current = await this.ownExploration(tenant, userId, key);
    await this.db.transaction(async (tx) => {
      await tx.delete(reportExplorations).where(and(eq(reportExplorations.tenantId, tenant.tenantId), eq(reportExplorations.id, current.id)));
      await tx.delete(reportUserStates).where(and(eq(reportUserStates.tenantId, tenant.tenantId), eq(reportUserStates.reportKey, key)));
      await this.log(tenant, userId, current.id, 'DELETE', { name: current.name }, tx);
    });
  }

  // ---------- internos ----------

  /** Un informe del catálogo o una exploración guardada de la empresa. */
  private async resolve(tenantId: number, key: string): Promise<CatalogReport & { kind: 'shopify' | 'exploration'; createdBy: string; period?: ReportPeriod }> {
    const builtIn = REPORTS_BY_KEY.get(key);
    if (builtIn) return { ...builtIn, kind: 'shopify', createdBy: 'Shopify' };
    const id = explorationId(key);
    const exploration = id ? (await this.explorations(tenantId, id))[0] : undefined;
    if (!exploration) throw new NotFoundException('Informe no encontrado');
    return {
      key,
      name: exploration.name,
      category: 'custom',
      query: exploration.query,
      period: 'fixed',
      kind: 'exploration',
      createdBy: exploration.creator ?? 'Usuario eliminado',
    };
  }

  /** Solo quien la creó (o quien administra la configuración) la cambia o borra. */
  private async ownExploration(tenant: TenantContext, userId: number, key: string): Promise<Exploration> {
    const id = explorationId(key);
    const row = id ? (await this.explorations(tenant.tenantId, id))[0] : undefined;
    if (!row) throw new NotFoundException('Informe no encontrado');
    if (row.createdByUserId !== userId && !hasPermission(tenant.permissions, 'settings:manage')) {
      throw new ForbiddenException('Solo quien creó este informe puede cambiarlo o eliminarlo');
    }
    return row;
  }

  private explorations(tenantId: number, id?: number): Promise<Exploration[]> {
    return this.db
      .select({
        id: reportExplorations.id,
        tenantId: reportExplorations.tenantId,
        name: reportExplorations.name,
        query: reportExplorations.query,
        createdByUserId: reportExplorations.createdByUserId,
        createdAt: reportExplorations.createdAt,
        updatedAt: reportExplorations.updatedAt,
        creator: sql<string | null>`nullif(trim(${users.firstName} || ' ' || ${users.lastName}), '')`,
      })
      .from(reportExplorations)
      .leftJoin(users, eq(users.id, reportExplorations.createdByUserId))
      .where(and(eq(reportExplorations.tenantId, tenantId), id ? eq(reportExplorations.id, id) : undefined))
      .orderBy(asc(reportExplorations.name));
  }

  private async states(tenantId: number, userId: number, key?: string): Promise<Map<string, { pinned: boolean; lastViewedAt: string | null }>> {
    const rows = await this.db
      .select()
      .from(reportUserStates)
      .where(and(eq(reportUserStates.tenantId, tenantId), eq(reportUserStates.userId, userId), key ? eq(reportUserStates.reportKey, key) : undefined));
    return new Map(rows.map((r) => [r.reportKey, { pinned: r.pinned, lastViewedAt: r.lastViewedAt?.toISOString() ?? null }]));
  }

  private async touch(tenantId: number, userId: number, key: string): Promise<void> {
    const now = new Date();
    await this.db
      .insert(reportUserStates)
      .values({ tenantId, userId, reportKey: key, lastViewedAt: now })
      .onConflictDoUpdate({ target: [reportUserStates.tenantId, reportUserStates.userId, reportUserStates.reportKey], set: { lastViewedAt: now } });
  }

  /** La tienda de la URL o, con "Todas las tiendas", la primera conectada; también la lista para elegir otra. */
  private async pickShop(tenant: TenantContext, handle: string | undefined): Promise<{ shop: ShopRow; shops: ReportShopRef[] }> {
    const rows = await this.db
      .select({ id: shops.id, name: shops.name, handle: shops.handle, status: shops.status, currencyCode: shops.currencyCode, ianaTimezone: shops.ianaTimezone })
      .from(shops)
      .where(eq(shops.tenantId, tenant.tenantId))
      .orderBy(asc(shops.id));
    const visible = rows.filter((s) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(s.id));
    if (handle && !visible.some((s) => s.handle === handle)) throw new NotFoundException('Tienda no encontrada');
    const connected = visible.filter((s) => s.status === 'installed');
    const shop = handle ? connected.find((s) => s.handle === handle) : connected[0];
    if (!shop) {
      throw new BadRequestException(
        handle ? 'Esta tienda no está conectada a Shopify: los informes se leen de Shopify.' : 'No hay tiendas conectadas a Shopify. Conecta una en Configuración → Tiendas.',
      );
    }
    return {
      shop: { id: shop.id, name: shop.name, handle: shop.handle, currencyCode: shop.currencyCode, ianaTimezone: shop.ianaTimezone },
      shops: connected.map((s) => ({ id: s.id, name: s.name, handle: s.handle })),
    };
  }

  private async execute(
    tenant: TenantContext,
    { shop, shops: list }: { shop: ShopRow; shops: ReportShopRef[] },
    query: string,
  ): Promise<Pick<ReportResult, 'query' | 'shop' | 'shops' | 'currency' | 'shopCurrency' | 'timezone' | 'columns' | 'rows' | 'warnings' | 'ranAt'>> {
    let r: Response;
    try {
      r = await this.shopify.graphql<Response>(tenant.tenantId, shop.id, REPORT_SHOPIFYQL, { query });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (isMissingScope(message)) {
        throw new ForbiddenException(`${shop.name}: la app de Shopify no tiene permiso para leer los informes (read_reports). Agrégalo en Shopify Dev y pulsa Actualizar en Configuración → Tiendas.`);
      }
      throw error;
    }
    const result = r.shopifyqlQuery;
    if (result?.parseErrors.length) {
      // Un mensaje por línea (la web lo muestra tal cual).
      throw new BadRequestException(result.parseErrors.map(translateParseError).join('\n'));
    }
    const table = parseReportTable(result?.tableData?.columns ?? [], result?.tableData?.rows ?? []);
    return {
      query,
      shop: { id: shop.id, name: shop.name, handle: shop.handle },
      shops: list,
      currency: getShopifyqlCurrency(query) ?? shop.currencyCode,
      shopCurrency: shop.currencyCode,
      timezone: shop.ianaTimezone,
      ...table,
      warnings: result?.parseWarnings ?? [],
      ranAt: new Date().toISOString(),
    };
  }

  private log(tenant: TenantContext, userId: number, entityId: number, action: 'CREATE' | 'UPDATE' | 'DELETE', changes: Record<string, unknown>, tx: Parameters<AuditService['record']>[1]) {
    return this.audit.record({ tenantId: tenant.tenantId, userId, source: 'ERP_USER', entityType: 'ReportExploration', entityId, action, changes }, tx);
  }
}
