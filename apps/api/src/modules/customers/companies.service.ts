import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  type CompaniesQuery,
  type CompanyAddress,
  type CompanyCreateData,
  type CompanyListItem,
  type CompanyLocationData,
  type CompanyLocationSaveData,
  type CompanyLocationView,
  type CompanyResponse,
  type CompanyUpdateData,
  type Paginated,
  paginated,
} from '@erp/contracts';
import type { Tx } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { AuditService } from '../audit/audit.service.js';
import type { CompanyAddressData } from './companies.schema.js';
import { CompaniesRepository, type CompanyLocationRow, type CompanyRow, type LocationValues } from './companies.repository.js';
import { CustomersRepository } from './customers.repository.js';

const NOT_FOUND = 'Empresa no encontrada';
const CONFLICT = 'Otra persona cambió esta empresa. Recarga la página para ver sus cambios.';

type Found = NonNullable<Awaited<ReturnType<CompaniesRepository['find']>>>;

/**
 * Empresas (Shopify B2B, como en Shopify > Clientes > Empresas): sucursales con su configuración de pago e impuestos,
 * y los clientes que compran para ellas. Las de una tienda se envían a ella; sin tienda, viven solo en el ERP.
 */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly repo: CompaniesRepository,
    private readonly customers: CustomersRepository,
    private readonly audit: AuditService,
  ) {}

  async list(tenant: TenantContext, query: CompaniesQuery): Promise<Paginated<CompanyListItem>> {
    const shopId = query.shop ? await this.resolveShop(tenant, query.shop) : undefined;
    const rows = await this.repo.list(tenant.tenantId, shopId, tenant.allowedShopIds, query.q);
    const dir = query.sort.startsWith('-') ? -1 : 1;
    const key = query.sort.replace('-', '');
    rows.sort((a, b) => {
      const by =
        key === 'orders'
          ? a.company.ordersCount - b.company.ordersCount
          : key === 'spent'
            ? Number(a.company.totalSpent) - Number(b.company.totalSpent)
            : a.company.name.localeCompare(b.company.name, 'es');
      return dir * by || a.company.id - b.company.id;
    });
    const visible = rows.slice((query.page - 1) * query.pageSize, query.page * query.pageSize);
    return paginated(visible.map(listItem), rows.length, query);
  }

  async get(tenant: TenantContext, id: number): Promise<CompanyResponse> {
    const found = await this.findOrFail(tenant, id);
    const c = found.company;
    const [locations, contacts, roles, push] = await Promise.all([
      this.repo.locationsOf(id),
      this.repo.contactsOf(id),
      this.repo.rolesOf(id),
      c.shopId ? this.repo.pushOf(id) : undefined,
    ]);
    const contactById = new Map(contacts.map((x) => [x.contact.id, x]));
    return {
      ...listItem(found),
      note: c.note,
      customerSince: (c.customerSince ?? c.createdAt).toISOString(),
      createdAt: (c.shopifyCreatedAt ?? c.createdAt).toISOString(),
      version: c.version,
      locations: locations.map((l) => ({
        ...locationView(l),
        contacts: roles
          .filter((r) => r.locationId === l.id && contactById.has(r.contactId))
          .map((r) => ({ customerId: contactById.get(r.contactId)!.contact.customerId, name: contactById.get(r.contactId)!.name, role: r.role }))
          .sort((a, b) => a.name.localeCompare(b.name, 'es')),
      })),
      contacts: contacts.map((x) => ({
        id: x.contact.id,
        customerId: x.contact.customerId,
        name: x.name,
        email: x.email,
        isMain: c.mainContactId === x.contact.id,
        title: x.contact.title,
      })),
      shopify: push ? { status: push.status === 'processing' ? 'pending' : push.status, message: push.lastError, pushedAt: push.pushedAt?.toISOString() ?? null } : null,
    };
  }

  async create(tenant: TenantContext, userId: number, input: CompanyCreateData): Promise<CompanyResponse> {
    const currency = input.shopId ? await this.assertShop(tenant, input.shopId) : null;
    const location = { ...input.location, name: input.location.name || input.name };
    const main = input.mainContactCustomerId;
    const customerIds = unique([...(main ? [main] : []), ...location.contactCustomerIds]);
    await this.assertCustomers(tenant, input.shopId, customerIds);
    const id = await this.repo.transaction(async (tx) => {
      const company = await this.repo.insertCompany(
        {
          tenantId: tenant.tenantId,
          shopId: input.shopId,
          name: input.name,
          externalId: input.externalId,
          note: input.note,
          customerSince: new Date(),
          origin: 'ERP',
          createdByUserId: userId,
          currencyCode: currency,
        },
        tx,
      );
      const created = await this.repo.insertLocation(company, locationValues(location), tx);
      const contacts = await this.repo.setContacts(company, customerIds, tx);
      // El contacto principal también puede hacer pedidos en la primera sucursal (como en Shopify).
      await this.repo.setLocationContacts(tenant.tenantId, created.id, customerIds.map((c) => contacts.get(c)!), tx);
      if (main) await this.repo.setMainContact(company.id, contacts.get(main)!, tx);
      await this.record(tx, tenant, userId, company.id, 'CREATE', { new: { name: input.name, shopId: input.shopId, location: location.name } });
      await this.queue(tenant, company, tx);
      return company.id;
    });
    return this.get(tenant, id);
  }

  /** Nombre, identificación, nota, clientes y contacto principal. */
  async update(tenant: TenantContext, userId: number, id: number, input: CompanyUpdateData): Promise<CompanyResponse> {
    const { company: current } = await this.findOrFail(tenant, id);
    const main = input.mainContactCustomerId;
    const customerIds = unique([...input.contactCustomerIds, ...(main ? [main] : [])]);
    await this.assertCustomers(tenant, current.shopId, customerIds);
    await this.repo.transaction(async (tx) => {
      const saved = await this.repo.updateCompany(tenant.tenantId, id, input.version, { name: input.name, externalId: input.externalId, note: input.note }, tx);
      if (!saved) throw new ConflictException(CONFLICT);
      const contacts = await this.repo.setContacts(saved, customerIds, tx);
      await this.repo.setMainContact(id, main ? contacts.get(main)! : null, tx);
      await this.record(tx, tenant, userId, id, 'UPDATE', {
        old: { name: current.name, externalId: current.externalId, note: current.note },
        new: { name: input.name, externalId: input.externalId, note: input.note, contacts: customerIds.length },
      });
      await this.queue(tenant, saved, tx);
    });
    return this.get(tenant, id);
  }

  async createLocation(tenant: TenantContext, userId: number, id: number, input: CompanyLocationSaveData): Promise<CompanyResponse> {
    const { company } = await this.findOrFail(tenant, id);
    await this.assertCustomers(tenant, company.shopId, input.contactCustomerIds);
    await this.repo.transaction(async (tx) => {
      const saved = await this.bump(tenant, id, input.version, tx);
      const location = await this.repo.insertLocation(saved, locationValues(input), tx);
      await this.saveLocationContacts(tenant, saved, location.id, input.contactCustomerIds, tx);
      await this.record(tx, tenant, userId, id, 'UPDATE', { new: { location: input.name } });
      await this.queue(tenant, saved, tx);
    });
    return this.get(tenant, id);
  }

  async updateLocation(tenant: TenantContext, userId: number, id: number, locationId: number, input: CompanyLocationSaveData): Promise<CompanyResponse> {
    const { company } = await this.findOrFail(tenant, id);
    await this.assertCustomers(tenant, company.shopId, input.contactCustomerIds);
    await this.repo.transaction(async (tx) => {
      const saved = await this.bump(tenant, id, input.version, tx);
      if (!(await this.repo.updateLocation(id, locationId, locationValues(input), tx))) throw new NotFoundException('Sucursal no encontrada');
      await this.saveLocationContacts(tenant, saved, locationId, input.contactCustomerIds, tx);
      await this.record(tx, tenant, userId, id, 'UPDATE', { new: { location: input.name } });
      await this.queue(tenant, saved, tx);
    });
    return this.get(tenant, id);
  }

  async removeLocation(tenant: TenantContext, userId: number, id: number, locationId: number, version: number): Promise<CompanyResponse> {
    await this.findOrFail(tenant, id);
    const locations = await this.repo.locationsOf(id);
    const location = locations.find((l) => l.id === locationId);
    if (!location) throw new NotFoundException('Sucursal no encontrada');
    if (locations.length === 1) throw new BadRequestException('La empresa necesita al menos una sucursal');
    await this.repo.transaction(async (tx) => {
      const saved = await this.bump(tenant, id, version, tx);
      await this.repo.removeLocation(locationId, tx);
      await this.record(tx, tenant, userId, id, 'UPDATE', { old: { location: location.name } });
      await this.queue(tenant, saved, tx);
    });
    return this.get(tenant, id);
  }

  async remove(tenant: TenantContext, userId: number, ids: number[]): Promise<{ affected: number }> {
    for (const id of ids) await this.findOrFail(tenant, id);
    return this.repo.transaction(async (tx) => {
      const removed = await this.repo.softDelete(tenant.tenantId, ids, tx);
      for (const { id, name, shopId } of removed) {
        await this.record(tx, tenant, userId, id, 'DELETE', { old: { name, shopId } });
        if (shopId) await this.repo.enqueuePush(tenant.tenantId, shopId, id, tx);
      }
      // Lo que nunca llegó a Shopify (o es solo del ERP) se borra ya; lo demás, cuando se elimine en la tienda.
      await this.repo.hardDelete(
        removed.filter((r) => !r.shopId || !r.shopifyGid).map((r) => r.id),
        tx,
      );
      return { affected: removed.length };
    });
  }

  async retryShopifyPush(tenant: TenantContext, id: number): Promise<{ queued: number }> {
    await this.findOrFail(tenant, id);
    return { queued: await this.repo.requeue(id) };
  }

  // ---------- internos ----------

  /** Clientes de la sucursal: también quedan como clientes de la empresa. */
  private async saveLocationContacts(tenant: TenantContext, company: CompanyRow, locationId: number, customerIds: number[], tx: Tx): Promise<void> {
    const current = (await this.repo.contactsOf(company.id)).map((c) => c.contact.customerId);
    const contacts = await this.repo.setContacts(company, unique([...current, ...customerIds]), tx);
    await this.repo.setLocationContacts(
      tenant.tenantId,
      locationId,
      customerIds.map((c) => contacts.get(c)!),
      tx,
    );
  }

  /** Cualquier cambio en la empresa o sus sucursales sube su versión (si otra persona la cambió, 409). */
  private async bump(tenant: TenantContext, id: number, version: number, tx: Tx): Promise<CompanyRow> {
    const saved = await this.repo.updateCompany(tenant.tenantId, id, version, {}, tx);
    if (!saved) throw new ConflictException(CONFLICT);
    return saved;
  }

  private async queue(tenant: TenantContext, company: CompanyRow, tx: Tx): Promise<void> {
    if (company.shopId) await this.repo.enqueuePush(tenant.tenantId, company.shopId, company.id, tx);
  }

  /** Contactos: clientes del tenant y, si la empresa es de una tienda, de esa tienda (Shopify no mezcla tiendas). */
  private async assertCustomers(tenant: TenantContext, shopId: number | null, ids: number[]): Promise<void> {
    const found = await this.repo.customersFor(tenant.tenantId, shopId, ids);
    if (found.length !== ids.length) {
      throw new BadRequestException(shopId ? 'Algún cliente no existe o es de otra tienda' : 'Algún cliente no existe');
    }
  }

  private async findOrFail(tenant: TenantContext, id: number): Promise<Found> {
    const found = await this.repo.find(tenant.tenantId, id);
    const shopId = found?.company.shopId;
    if (!found || (shopId && tenant.allowedShopIds && !tenant.allowedShopIds.includes(shopId))) throw new NotFoundException(NOT_FOUND);
    return found;
  }

  private async resolveShop(tenant: TenantContext, handle: string): Promise<number> {
    const id = await this.customers.shopIdByHandle(tenant.tenantId, handle);
    if (!id || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(id))) throw new NotFoundException('Tienda no encontrada');
    return id;
  }

  /** La tienda existe y está conectada; devuelve su moneda. */
  private async assertShop(tenant: TenantContext, shopId: number): Promise<string> {
    const shop = await this.customers.shop(tenant.tenantId, shopId);
    if (!shop || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(shopId))) throw new BadRequestException('La tienda no existe');
    if (!shop.connected) throw new BadRequestException('La tienda no está conectada a Shopify');
    return shop.currency;
  }

  private record(tx: Tx, tenant: TenantContext, userId: number, entityId: number, action: 'CREATE' | 'UPDATE' | 'DELETE', changes: Record<string, unknown>) {
    return this.audit.record({ tenantId: tenant.tenantId, userId, source: 'ERP_USER', entityType: 'Company', entityId, action, changes }, tx);
  }
}

const unique = (ids: number[]) => [...new Set(ids)];

function listItem(r: Found): CompanyListItem {
  const c = r.company;
  return {
    id: c.id,
    name: c.name,
    externalId: c.externalId,
    approved: r.approved,
    locationsCount: r.locationsCount,
    mainContact: r.mainCustomerId ? { customerId: r.mainCustomerId, name: r.mainCustomerName ?? '' } : null,
    ordersCount: c.ordersCount,
    totalSpent: c.totalSpent,
    currency: c.currencyCode,
    shop: c.shopId ? { id: c.shopId, name: r.shopName ?? '' } : null,
  };
}

const toAddressData = (a: CompanyAddress | null): CompanyAddressData | null => (a ? { ...a, companyName: null } : null);

const toAddress = (a: CompanyAddressData | null): CompanyAddress | null =>
  a?.address1 && a.countryCode
    ? {
        recipient: a.recipient,
        firstName: a.firstName,
        lastName: a.lastName,
        address1: a.address1,
        address2: a.address2,
        city: a.city,
        province: a.province,
        zoneCode: a.zoneCode,
        zip: a.zip,
        countryCode: a.countryCode,
        phone: a.phone,
      }
    : null;

/** Lo que se guarda de una sucursal: con "misma dirección", la de facturación es la de envío. */
function locationValues(l: CompanyLocationData): LocationValues {
  const shipping = toAddressData(l.shippingAddress);
  return {
    name: l.name,
    externalId: l.externalId,
    phone: l.phone,
    note: l.note,
    shippingAddress: shipping,
    billingAddress: l.billingSameAsShipping ? shipping : toAddressData(l.billingAddress),
    paymentTermsTemplateGid: l.paymentTermsTemplateGid,
    checkoutToDraft: l.checkoutToDraft,
    editableShippingAddress: l.editableShippingAddress,
    taxRegistrationId: l.taxRegistrationId,
    taxExempt: l.taxExempt,
  };
}

const sameAddress = (a: CompanyAddress | null, b: CompanyAddress | null) => JSON.stringify(a) === JSON.stringify(b);

function locationView(l: CompanyLocationRow): Omit<CompanyLocationView, 'contacts'> {
  const shippingAddress = toAddress(l.shippingAddress);
  const billingAddress = toAddress(l.billingAddress);
  return {
    id: l.id,
    name: l.name,
    externalId: l.externalId,
    phone: l.phone,
    note: l.note,
    shippingAddress,
    billingAddress,
    billingSameAsShipping: sameAddress(shippingAddress, billingAddress),
    paymentTermsTemplateGid: l.paymentTermsTemplateGid,
    checkoutToDraft: l.checkoutToDraft,
    editableShippingAddress: l.editableShippingAddress,
    taxRegistrationId: l.taxRegistrationId,
    taxExempt: l.taxExempt,
    ordersCount: l.ordersCount,
    totalSpent: l.totalSpent,
  };
}
