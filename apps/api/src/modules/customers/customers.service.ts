import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type CustomerAddress,
  type CustomerData,
  customerDisplayName,
  type CustomerListItem,
  type CustomerResponse,
  type CustomersQuery,
  type CustomerTimelineEvent,
  type Paginated,
  paginated,
} from '@erp/contracts';
import type { Tx } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import { CompaniesRepository } from './companies.repository.js';
import { CustomerCommentsService, type TimelineComment } from './customer-comments.service.js';
import { type CustomerAddressRow, type CustomerRow, CustomersRepository } from './customers.repository.js';

const STALE = 'Otra persona modificó este cliente mientras lo editabas. Recarga la página para ver sus cambios.';
const NOT_FOUND = 'Cliente no encontrado';

/** Cliente con todo lo necesario para enviarlo a su tienda (`row.deletedAt` = hay que eliminarlo allí). */
export type CustomerForShopify = {
  row: CustomerRow;
  addresses: CustomerAddressRow[];
  emailMarketing: boolean;
  smsMarketing: boolean;
};

/** Montos decimales sin ceros de sobra: "120.5000" -> "120.50". */
const money = (value: string) => Number(value).toFixed(2);

/** Clientes de las tiendas (espejo de Shopify) y los creados solo en el ERP. */
@Injectable()
export class CustomersService {
  constructor(
    private readonly repo: CustomersRepository,
    private readonly companies: CompaniesRepository,
    private readonly audit: AuditService,
    private readonly comments: CustomerCommentsService,
  ) {}

  async list(tenant: TenantContext, query: CustomersQuery): Promise<Paginated<CustomerListItem>> {
    const shopId = await this.resolveShop(tenant, query.shop);
    const { items, total } = await this.repo.listPage(tenant.tenantId, query, shopId, tenant.allowedShopIds);
    return paginated(
      items.map(customerListItem),
      total,
      query,
    );
  }

  /** `userId`: quién mira (para saber qué comentarios puede borrar). */
  async get(tenant: TenantContext, id: number, userId: number | null = null): Promise<CustomerResponse> {
    return this.detail(tenant, await this.findOrFail(tenant, id), userId);
  }

  async create(tenant: TenantContext, userId: number, input: CustomerData): Promise<CustomerResponse> {
    const shop = input.shopId ? await this.assertShop(tenant, input.shopId) : undefined;
    const currency = shop?.currency ?? (await this.repo.reportingCurrency(tenant.tenantId));
    const row = await this.repo.transaction(async (tx) => {
      const created = await this.repo.insert(
        { tenantId: tenant.tenantId, shopId: shop?.id ?? null, ...columns(input), amountSpentCurrency: currency, state: 'DISABLED' },
        tx,
      );
      await this.saveChildren(tenant, created.id, input, tx);
      await this.repo.linkProfile(tenant.tenantId, created.id, tx);
      await this.record(tx, tenant, userId, created.id, 'CREATE', { new: summary(input) });
      if (shop) await this.repo.enqueuePush(tenant.tenantId, shop.id, created.id, tx);
      return created;
    });
    // Se lee de nuevo: la dirección predeterminada se marca al guardar las direcciones.
    return this.get(tenant, row.id, userId);
  }

  async update(tenant: TenantContext, userId: number, id: number, input: CustomerData): Promise<CustomerResponse> {
    const current = await this.findOrFail(tenant, id);
    if (input.version !== undefined && input.version !== current.version) throw new ConflictException(STALE);
    const row = await this.repo.transaction(async (tx) => {
      const foreign = await this.repo.foreignAddressIds(
        id,
        input.addresses.flatMap((a) => (a.id ? [a.id] : [])),
        tx,
      );
      if (foreign.length > 0) throw new BadRequestException('Alguna dirección ya no existe (recarga la página)');
      // La tienda no cambia: en Shopify un cliente es de una sola tienda.
      const updated = await this.repo.update(tenant.tenantId, id, input.version, columns(input), tx);
      if (!updated) throw new ConflictException(STALE);
      await this.saveChildren(tenant, id, input, tx);
      await this.repo.linkProfile(tenant.tenantId, id, tx);
      await this.record(tx, tenant, userId, id, 'UPDATE', {
        old: { displayName: current.displayName, email: current.email, phone: current.phone },
        new: summary(input),
      });
      if (current.shopId) await this.repo.enqueuePush(tenant.tenantId, current.shopId, id, tx);
      return updated;
    });
    return this.get(tenant, row.id, userId);
  }

  /** Elimina los clientes (también en su tienda). Como en Shopify, uno con pedidos no se puede eliminar. */
  async remove(tenant: TenantContext, userId: number, ids: number[]): Promise<{ affected: number }> {
    for (const id of ids) {
      const row = await this.findOrFail(tenant, id);
      if (row.numberOfOrders > 0) {
        throw new ConflictException(`"${row.displayName}" tiene pedidos: un cliente con pedidos no se puede eliminar (Shopify tampoco lo permite)`);
      }
    }
    return this.repo.transaction(async (tx) => {
      const removed = await this.repo.softDelete(tenant.tenantId, ids, tx);
      for (const { id, ...old } of removed) {
        await this.record(tx, tenant, userId, id, 'DELETE', { old });
        if (old.shopId) await this.repo.enqueuePush(tenant.tenantId, old.shopId, id, tx);
      }
      await this.repo.refreshProfiles(
        tenant.tenantId,
        removed.map((c) => c.customerProfileId),
        tx,
      );
      return { affected: removed.length };
    });
  }

  /** Vuelve a poner en cola el envío a su tienda (ej. tras un error). */
  async retryShopifyPush(tenant: TenantContext, id: number): Promise<{ queued: number }> {
    const row = await this.findOrFail(tenant, id);
    if (!row.shopId) return { queued: 0 };
    await this.repo.transaction((tx) => this.repo.enqueuePush(tenant.tenantId, row.shopId!, id, tx));
    return { queued: 1 };
  }

  /** Estado actual para enviarlo a Shopify (también si se eliminó); undefined si no existe. */
  async forShopify(tenantId: number, id: number): Promise<CustomerForShopify | undefined> {
    const row = await this.repo.findById(tenantId, id, { deleted: true });
    if (!row) return undefined;
    const [addresses, consents] = await Promise.all([this.repo.addresses(id), this.repo.consents(id)]);
    return { row, addresses, emailMarketing: consents.email?.marketingState === 'SUBSCRIBED', smsMarketing: consents.sms?.marketingState === 'SUBSCRIBED' };
  }

  // ---------- internos ----------

  private async findOrFail(tenant: TenantContext, id: number): Promise<CustomerRow> {
    const row = await this.repo.findById(tenant.tenantId, id);
    // Un usuario limitado a ciertas tiendas no ve los clientes de las demás (404: no se revela).
    if (!row || (row.shopId && tenant.allowedShopIds && !tenant.allowedShopIds.includes(row.shopId))) throw new NotFoundException(NOT_FOUND);
    return row;
  }

  /** Filtro "por tienda" de la lista: que no exista o el usuario no tenga acceso = 404 (no se revela). */
  private async resolveShop(tenant: TenantContext, handle: string | undefined): Promise<number | undefined> {
    if (!handle) return undefined;
    const id = await this.repo.shopIdByHandle(tenant.tenantId, handle);
    if (!id || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(id))) throw new NotFoundException('Tienda no encontrada');
    return id;
  }

  /** Tienda elegida al crear: de la empresa, visible para el usuario y conectada a Shopify. */
  private async assertShop(tenant: TenantContext, shopId: number) {
    const shop = await this.repo.shop(tenant.tenantId, shopId);
    if (!shop || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(shopId))) throw new BadRequestException('La tienda no existe');
    if (!shop.connected) throw new BadRequestException('La tienda no está conectada a Shopify');
    return shop;
  }

  /** Direcciones y suscripciones (el estado de suscripción solo cambia si se marcó o desmarcó). */
  private async saveChildren(tenant: TenantContext, id: number, input: CustomerData, tx: Tx) {
    const defaultIndex = Math.max(
      0,
      input.addresses.findIndex((a) => a.isDefault),
    );
    await this.repo.replaceAddresses(
      tenant.tenantId,
      id,
      input.addresses.map(({ isDefault: _d, ...a }) => a),
      defaultIndex,
      tx,
    );
    const consents = await this.repo.consents(id, tx);
    const now = new Date();
    const emailWas = consents.email?.marketingState === 'SUBSCRIBED';
    if (!input.email) await this.repo.setEmailConsent(tenant.tenantId, id, null, tx);
    else if (input.emailMarketing !== emailWas || !consents.email) {
      const state = input.emailMarketing ? 'SUBSCRIBED' : consents.email && emailWas ? 'UNSUBSCRIBED' : (consents.email?.marketingState ?? 'NOT_SUBSCRIBED');
      await this.repo.setEmailConsent(tenant.tenantId, id, { state, optInLevel: 'SINGLE_OPT_IN', updatedAt: now }, tx);
    }
    const smsWas = consents.sms?.marketingState === 'SUBSCRIBED';
    if (!input.phone) await this.repo.setSmsConsent(tenant.tenantId, id, null, tx);
    else if (input.smsMarketing !== smsWas || !consents.sms) {
      const state = input.smsMarketing ? 'SUBSCRIBED' : consents.sms && smsWas ? 'UNSUBSCRIBED' : (consents.sms?.marketingState ?? 'NOT_SUBSCRIBED');
      await this.repo.setSmsConsent(tenant.tenantId, id, { state, optInLevel: 'SINGLE_OPT_IN', updatedAt: now, collectedFrom: 'OTHER' }, tx);
    }
  }

  private async detail(tenant: TenantContext, row: CustomerRow, userId: number | null): Promise<CustomerResponse> {
    const [addresses, consents, shop, push, trail, companyList, credit] = await Promise.all([
      this.repo.addresses(row.id),
      this.repo.consents(row.id),
      row.shopId ? this.repo.shop(tenant.tenantId, row.shopId) : undefined,
      row.shopId ? this.repo.pushOf(row.id) : undefined,
      this.repo.auditTrail(tenant.tenantId, row.id, TIMELINE_LIMIT),
      this.companies.forCustomer(row.id),
      this.companies.creditFor(row.id),
    ]);
    const comments = await this.comments.forTimeline(row.id, userId, TIMELINE_LIMIT);
    const creditScope = shop?.scopes.some((s) => s === 'read_store_credit_accounts' || s === 'write_store_credit_accounts') ?? false;
    return {
      id: row.id,
      displayName: row.displayName,
      firstName: row.firstName,
      lastName: row.lastName,
      email: row.email,
      phone: row.phone,
      locale: row.locale,
      note: row.note,
      tags: row.tags,
      taxExempt: row.taxExempt,
      state: row.state,
      verifiedEmail: row.verifiedEmail,
      emailMarketingState: consents.email?.marketingState ?? null,
      smsMarketingState: consents.sms?.marketingState ?? null,
      addresses: addresses.map((a) => toAddress(a, row.defaultAddressId)),
      numberOfOrders: row.numberOfOrders,
      amountSpent: money(row.amountSpent),
      currency: row.amountSpentCurrency,
      shop: shop ? { id: shop.id, name: shop.name, connected: shop.connected } : null,
      linked: !!row.shopifyGid,
      shopify: push
        ? {
            status: push.status === 'processing' ? 'pending' : push.status,
            message: push.lastError,
            pushedAt: push.pushedAt?.toISOString() ?? null,
          }
        : null,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      timeline: timeline(row, trail, push?.pushedAt ?? null, comments),
      companies: companyList,
      // Sin el permiso de Shopify (o solo del ERP) no se sabe: null, no "sin crédito".
      storeCredit: creditScope && row.shopifyGid ? credit : null,
    };
  }

  private record(tx: Tx, tenant: TenantContext, userId: number, entityId: number, action: 'CREATE' | 'UPDATE' | 'DELETE', changes: Record<string, unknown>) {
    return this.audit.record({ tenantId: tenant.tenantId, userId, source: 'ERP_USER', entityType: 'Customer', entityId, action, changes }, tx);
  }
}

const columns = (input: CustomerData) => ({
  firstName: input.firstName,
  lastName: input.lastName,
  email: input.email,
  phone: input.phone,
  displayName: customerDisplayName(input),
  locale: input.locale,
  note: input.note,
  tags: input.tags,
  taxExempt: input.taxExempt,
});

const summary = (input: CustomerData) => ({
  displayName: customerDisplayName(input),
  email: input.email,
  phone: input.phone,
  tags: input.tags,
  addresses: input.addresses.length,
  emailMarketing: input.emailMarketing,
  smsMarketing: input.smsMarketing,
});

function toAddress(a: CustomerAddressRow, defaultId: number | null): CustomerAddress {
  return {
    id: a.id,
    firstName: a.firstName,
    lastName: a.lastName,
    company: a.company,
    address1: a.address1,
    address2: a.address2,
    city: a.city,
    province: a.province,
    provinceCode: a.provinceCode,
    countryCode: a.countryCode,
    zip: a.zip,
    phone: a.phone,
    isDefault: a.id === defaultId,
  };
}

const TIMELINE_LIMIT = 50;

/**
 * Cronología: lo hecho en el ERP (auditoría), cuándo se trajo de Shopify (si no se creó aquí)
 * y el último envío a la tienda.
 */
function timeline(
  row: CustomerRow,
  trail: { at: Date; action: string; user: string | null }[],
  pushedAt: Date | null,
  comments: TimelineComment[],
): CustomerTimelineEvent[] {
  const events: CustomerTimelineEvent[] = trail.flatMap((e) =>
    e.action === 'CREATE' || e.action === 'UPDATE'
      ? [{ at: e.at.toISOString(), kind: e.action === 'CREATE' ? ('CREATED' as const) : ('UPDATED' as const), user: e.user }]
      : [],
  );
  if (row.shopifyGid && !trail.some((e) => e.action === 'CREATE')) events.push({ at: row.createdAt.toISOString(), kind: 'IMPORTED', user: null });
  if (pushedAt) events.push({ at: pushedAt.toISOString(), kind: 'PUSHED', user: null });
  for (const c of comments) events.push({ at: c.at.toISOString(), kind: 'COMMENT', user: c.user, comment: c.comment });
  return events.sort((a, b) => b.at.localeCompare(a.at)).slice(0, TIMELINE_LIMIT);
}

type ListRow = Awaited<ReturnType<CustomersRepository['listPage']>>['items'][number];

/** Fila de la lista de clientes (también la usan los segmentos). */
export function customerListItem({ shopId, shopName, note, amountSpent, ...c }: ListRow): CustomerListItem {
  return {
    ...c,
    amountSpent: money(amountSpent),
    hasNote: !!note,
    note: note ? note.slice(0, 200) : null,
    shop: shopId ? { id: shopId, name: shopName! } : null,
  };
}
