import { Inject, Injectable } from '@nestjs/common';
import { COMPANY_ROLE_ORDERING, type CustomerCompany, type CustomerStoreCredit, likePattern } from '@erp/contracts';
import { and, asc, eq, inArray, isNotNull, isNull, notInArray, or, type SQL, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../shared/database/database.module.js';
import { users } from '../identity/identity.schema.js';
import { shops } from '../shops/shops.schema.js';
import { shopifyCompanyPushes } from '../sync/infrastructure/persistence/sync.schema.js';
import {
  type CompanyAddressData,
  companies,
  companyContactRoleAssignments,
  companyContacts,
  companyLocations,
  customerStoreCreditAccounts,
} from './companies.schema.js';
import { customers } from './customers.schema.js';

type Executor = Database | Tx;

export type CompanyRow = typeof companies.$inferSelect;
export type CompanyLocationRow = typeof companyLocations.$inferSelect;
export type CompanyContactRow = typeof companyContacts.$inferSelect;
export type CompanyRoleRow = typeof companyContactRoleAssignments.$inferSelect;

/** Empresa tal como está en Shopify (ya traducida). */
export type CompanySnapshot = {
  gid: string;
  name: string;
  externalId: string | null;
  note: string | null;
  customerSince: Date | null;
  mainContactGid: string | null;
  ordersCount: number;
  totalSpent: string;
  currencyCode: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type CompanyLocationSnapshot = {
  gid: string;
  name: string;
  externalId: string | null;
  phone: string | null;
  locale: string | null;
  currencyCode: string | null;
  note: string | null;
  billingAddress: CompanyAddressData | null;
  shippingAddress: CompanyAddressData | null;
  paymentTermsTemplateGid: string | null;
  checkoutToDraft: boolean;
  editableShippingAddress: boolean;
  taxRegistrationId: string | null;
  taxExempt: boolean;
  ordersCount: number;
  totalSpent: string;
  createdAt: Date;
  updatedAt: Date;
};

/** El cliente como contacto de una empresa, con su rol en cada ubicación. */
export type CompanyContactSnapshot = {
  gid: string;
  title: string | null;
  locale: string | null;
  createdAt: Date;
  updatedAt: Date;
  company: CompanySnapshot;
  roles: { gid: string; roleGid: string; roleName: string; location: CompanyLocationSnapshot }[];
  /** Llegaron todos los permisos (si no, los que faltan no se borran). */
  rolesComplete: boolean;
};

/** Contacto leído desde la empresa (importación de empresas): el cliente y la sucursal van por GID. */
export type CompanyMemberSnapshot = {
  gid: string;
  title: string | null;
  locale: string | null;
  customerGid: string;
  createdAt: Date;
  updatedAt: Date;
  roles: { gid: string; roleGid: string; roleName: string; locationGid: string }[];
  rolesComplete: boolean;
};

export type StoreCreditSnapshot = { gid: string; balance: string; currencyCode: string; createdAt: Date };

/** Lo editable de una sucursal (sin empresa ni tienda). */
export type LocationValues = Pick<
  CompanyLocationRow,
  | 'name'
  | 'externalId'
  | 'phone'
  | 'note'
  | 'shippingAddress'
  | 'billingAddress'
  | 'paymentTermsTemplateGid'
  | 'checkoutToDraft'
  | 'editableShippingAddress'
  | 'taxRegistrationId'
  | 'taxExempt'
>;

export type CompanyTree = {
  company: CompanyRow;
  locations: CompanyLocationRow[];
  contacts: (CompanyContactRow & { customerGid: string | null; customerName: string })[];
  roles: CompanyRoleRow[];
};

const alive = (tenantId: number) => and(eq(companies.tenantId, tenantId), isNull(companies.deletedAt));
const gidSet = sql`shopify_gid is not null`;

/**
 * Shopify B2B (empresas, sucursales, contactos y sus permisos) y crédito en tienda. Las empresas se editan en el ERP
 * y se envían a su tienda; lo que se quita queda con deleted_at hasta que se quite en Shopify (si nunca llegó, se borra).
 */
@Injectable()
export class CompaniesRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  // ---------- lectura ----------

  private listQuery() {
    return this.db
      .select({
        company: companies,
        shopName: shops.name,
        locationsCount: sql<number>`(select count(*)::int from company_locations l where l.company_id = ${companies.id} and l.deleted_at is null)`,
        approved: sql<boolean>`exists (select 1 from company_contact_role_assignments r
          join company_contacts cc on cc.id = r.contact_id
          where cc.company_id = ${companies.id} and r.deleted_at is null and cc.deleted_at is null)`,
        mainCustomerId: customers.id,
        mainCustomerName: customers.displayName,
      })
      .from(companies)
      .leftJoin(shops, eq(shops.id, companies.shopId))
      .leftJoin(companyContacts, and(eq(companyContacts.id, companies.mainContactId), isNull(companyContacts.deletedAt)))
      .leftJoin(customers, eq(customers.id, companyContacts.customerId));
  }

  /** Empresas visibles (de una tienda, o de las tiendas del usuario y las del ERP) con lo que muestra la lista. */
  list(tenantId: number, shopId: number | undefined, allowedShopIds: number[] | null, q: string | undefined) {
    const filters: (SQL | undefined)[] = [alive(tenantId)];
    if (shopId) filters.push(eq(companies.shopId, shopId));
    else if (allowedShopIds) filters.push(or(isNull(companies.shopId), allowedShopIds.length ? inArray(companies.shopId, allowedShopIds) : sql`false`));
    if (q) filters.push(sql`(${companies.name} ilike ${likePattern(q)} or ${companies.externalId} ilike ${likePattern(q)})`);
    return this.listQuery()
      .where(and(...filters))
      .limit(5000);
  }

  async find(tenantId: number, id: number) {
    const [row] = await this.listQuery()
      .where(and(alive(tenantId), eq(companies.id, id)))
      .limit(1);
    return row;
  }

  locationsOf(companyId: number) {
    return this.db
      .select()
      .from(companyLocations)
      .where(and(eq(companyLocations.companyId, companyId), isNull(companyLocations.deletedAt)))
      .orderBy(asc(companyLocations.name), asc(companyLocations.id));
  }

  contactsOf(companyId: number) {
    return this.db
      .select({ contact: companyContacts, name: customers.displayName, email: customers.email })
      .from(companyContacts)
      .innerJoin(customers, eq(customers.id, companyContacts.customerId))
      .where(and(eq(companyContacts.companyId, companyId), isNull(companyContacts.deletedAt), isNull(customers.deletedAt)))
      .orderBy(asc(customers.displayName));
  }

  rolesOf(companyId: number) {
    return this.db
      .select({ locationId: companyContactRoleAssignments.locationId, contactId: companyContactRoleAssignments.contactId, role: companyContactRoleAssignments.roleName })
      .from(companyContactRoleAssignments)
      .innerJoin(companyContacts, eq(companyContacts.id, companyContactRoleAssignments.contactId))
      .where(and(eq(companyContacts.companyId, companyId), isNull(companyContactRoleAssignments.deletedAt), isNull(companyContacts.deletedAt)));
  }

  /** Clientes que pueden ser contactos: de la misma tienda (o cualquiera del tenant si la empresa es del ERP). */
  async customersFor(tenantId: number, shopId: number | null, ids: number[]): Promise<{ id: number }[]> {
    if (ids.length === 0) return [];
    return this.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), inArray(customers.id, ids), isNull(customers.deletedAt), shopId ? eq(customers.shopId, shopId) : undefined));
  }

  async creator(userId: number | null): Promise<string | null> {
    if (!userId) return null;
    const [u] = await this.db
      .select({ name: sql<string | null>`nullif(trim(concat_ws(' ', ${users.firstName}, ${users.lastName})), '')` })
      .from(users)
      .where(eq(users.id, userId));
    return u?.name ?? null;
  }

  /** Empresas de las que el cliente es contacto, con sus permisos por ubicación (ficha del cliente). */
  async forCustomer(customerId: number, tx: Executor = this.db): Promise<CustomerCompany[]> {
    const rows = await tx
      .select({ contactId: companyContacts.id, title: companyContacts.title, companyId: companies.id, name: companies.name, mainContactId: companies.mainContactId })
      .from(companyContacts)
      .innerJoin(companies, eq(companies.id, companyContacts.companyId))
      .where(and(eq(companyContacts.customerId, customerId), isNull(companyContacts.deletedAt), isNull(companies.deletedAt)))
      .orderBy(asc(companies.name));
    if (rows.length === 0) return [];
    const roles = await tx
      .select({ contactId: companyContactRoleAssignments.contactId, role: companyContactRoleAssignments.roleName, location: companyLocations.name })
      .from(companyContactRoleAssignments)
      .innerJoin(companyLocations, eq(companyLocations.id, companyContactRoleAssignments.locationId))
      .where(
        and(
          inArray(
            companyContactRoleAssignments.contactId,
            rows.map((r) => r.contactId),
          ),
          isNull(companyContactRoleAssignments.deletedAt),
          isNull(companyLocations.deletedAt),
        ),
      )
      .orderBy(asc(companyLocations.name));
    return rows.map((r) => ({
      id: r.companyId,
      name: r.name,
      isMainContact: r.mainContactId === r.contactId,
      title: r.title,
      permissions: roles.filter((x) => x.contactId === r.contactId).map(({ location, role }) => ({ location, role })),
    }));
  }

  async creditFor(customerId: number, tx: Executor = this.db): Promise<CustomerStoreCredit[]> {
    const rows = await tx
      .select({ amount: customerStoreCreditAccounts.balance, currency: customerStoreCreditAccounts.currencyCode })
      .from(customerStoreCreditAccounts)
      .where(eq(customerStoreCreditAccounts.customerId, customerId))
      .orderBy(asc(customerStoreCreditAccounts.currencyCode));
    return rows;
  }

  // ---------- edición en el ERP ----------

  async insertCompany(values: typeof companies.$inferInsert, tx: Tx): Promise<CompanyRow> {
    const [row] = await tx.insert(companies).values(values).returning();
    return row;
  }

  /** Cambia la empresa (o solo sube su versión): undefined si otra persona la cambió antes. */
  async updateCompany(
    tenantId: number,
    id: number,
    version: number,
    values: Partial<Pick<CompanyRow, 'name' | 'externalId' | 'note'>>,
    tx: Tx,
  ): Promise<CompanyRow | undefined> {
    const [row] = await tx
      .update(companies)
      .set({ ...values, version: sql`${companies.version} + 1`, updatedAt: new Date() })
      .where(and(alive(tenantId), eq(companies.id, id), eq(companies.version, version)))
      .returning();
    return row;
  }

  async insertLocation(company: CompanyRow, values: LocationValues, tx: Tx): Promise<CompanyLocationRow> {
    const [row] = await tx
      .insert(companyLocations)
      .values({ tenantId: company.tenantId, shopId: company.shopId, companyId: company.id, ...values })
      .returning();
    return row;
  }

  async updateLocation(companyId: number, id: number, values: LocationValues, tx: Tx): Promise<boolean> {
    const rows = await tx
      .update(companyLocations)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(companyLocations.companyId, companyId), eq(companyLocations.id, id), isNull(companyLocations.deletedAt)))
      .returning({ id: companyLocations.id });
    return rows.length > 0;
  }

  /** Quita una sucursal y los permisos en ella (si ya está en Shopify, queda marcada hasta quitarla allí). */
  async removeLocation(id: number, tx: Tx): Promise<void> {
    await this.removeRoles(eq(companyContactRoleAssignments.locationId, id), tx);
    await tx.delete(companyLocations).where(and(eq(companyLocations.id, id), isNull(companyLocations.shopifyGid)));
    await tx.update(companyLocations).set({ deletedAt: new Date() }).where(eq(companyLocations.id, id));
  }

  /**
   * Deja como contactos de la empresa exactamente esos clientes (los nuevos se agregan; los que faltan se quitan con
   * sus permisos). Devuelve el contacto de cada cliente.
   */
  async setContacts(company: CompanyRow, customerIds: number[], tx: Tx): Promise<Map<number, number>> {
    const current = await tx
      .select({ id: companyContacts.id, customerId: companyContacts.customerId })
      .from(companyContacts)
      .where(and(eq(companyContacts.companyId, company.id), isNull(companyContacts.deletedAt)));
    const byCustomer = new Map(current.map((c) => [c.customerId, c.id]));
    const gone = current.filter((c) => !customerIds.includes(c.customerId));
    if (gone.length) {
      const ids = gone.map((c) => c.id);
      await this.removeRoles(inArray(companyContactRoleAssignments.contactId, ids), tx);
      await tx.update(companies).set({ mainContactId: null }).where(and(eq(companies.id, company.id), inArray(companies.mainContactId, ids)));
      await tx.delete(companyContacts).where(and(inArray(companyContacts.id, ids), isNull(companyContacts.shopifyGid)));
      await tx.update(companyContacts).set({ deletedAt: new Date() }).where(inArray(companyContacts.id, ids));
      for (const c of gone) byCustomer.delete(c.customerId);
    }
    for (const customerId of customerIds) {
      if (byCustomer.has(customerId)) continue;
      const [row] = await tx
        .insert(companyContacts)
        .values({ tenantId: company.tenantId, shopId: company.shopId, companyId: company.id, customerId })
        .returning({ id: companyContacts.id });
      byCustomer.set(customerId, row.id);
    }
    return byCustomer;
  }

  /** Clientes que pueden hacer pedidos en la sucursal: los nuevos con "Ordering only"; los demás conservan su rol. */
  async setLocationContacts(tenantId: number, locationId: number, contactIds: number[], tx: Tx): Promise<void> {
    const current = await tx
      .select({ id: companyContactRoleAssignments.id, contactId: companyContactRoleAssignments.contactId })
      .from(companyContactRoleAssignments)
      .where(and(eq(companyContactRoleAssignments.locationId, locationId), isNull(companyContactRoleAssignments.deletedAt)));
    const gone = current.filter((r) => !contactIds.includes(r.contactId)).map((r) => r.id);
    if (gone.length) await this.removeRoles(inArray(companyContactRoleAssignments.id, gone), tx);
    const have = new Set(current.map((r) => r.contactId));
    const added = contactIds.filter((id) => !have.has(id));
    if (added.length) {
      await tx.insert(companyContactRoleAssignments).values(added.map((contactId) => ({ tenantId, contactId, locationId, roleName: COMPANY_ROLE_ORDERING })));
    }
  }

  async setMainContact(companyId: number, contactId: number | null, tx: Tx): Promise<void> {
    await tx.update(companies).set({ mainContactId: contactId }).where(eq(companies.id, companyId));
  }

  async softDelete(tenantId: number, ids: number[], tx: Tx): Promise<{ id: number; name: string; shopId: number | null; shopifyGid: string | null }[]> {
    return tx
      .update(companies)
      .set({ deletedAt: new Date(), updatedAt: new Date() })
      .where(and(alive(tenantId), inArray(companies.id, ids)))
      .returning({ id: companies.id, name: companies.name, shopId: companies.shopId, shopifyGid: companies.shopifyGid });
  }

  /** Borra para siempre (empresas del ERP o que nunca llegaron a Shopify). */
  async hardDelete(ids: number[], tx: Tx): Promise<void> {
    if (ids.length) await tx.delete(companies).where(inArray(companies.id, ids));
  }

  private async removeRoles(where: SQL | undefined, tx: Tx): Promise<void> {
    await tx.delete(companyContactRoleAssignments).where(and(where, isNull(companyContactRoleAssignments.shopifyGid)));
    await tx.update(companyContactRoleAssignments).set({ deletedAt: new Date() }).where(and(where, isNull(companyContactRoleAssignments.deletedAt)));
  }

  // ---------- cola de envíos a Shopify ----------

  async enqueuePush(tenantId: number, shopId: number, companyId: number, tx: Tx): Promise<void> {
    await tx
      .insert(shopifyCompanyPushes)
      .values({ tenantId, shopId, companyId })
      .onConflictDoUpdate({
        target: shopifyCompanyPushes.companyId,
        set: { revision: sql`${shopifyCompanyPushes.revision} + 1`, status: 'pending', attempts: 0, nextAttemptAt: sql`now()`, lastError: null },
      });
  }

  async pushOf(companyId: number) {
    const [row] = await this.db.select().from(shopifyCompanyPushes).where(eq(shopifyCompanyPushes.companyId, companyId));
    return row;
  }

  async requeue(companyId: number): Promise<number> {
    const rows = await this.db
      .update(shopifyCompanyPushes)
      .set({ status: 'pending', attempts: 0, nextAttemptAt: sql`now()`, lastError: null })
      .where(and(eq(shopifyCompanyPushes.companyId, companyId), inArray(shopifyCompanyPushes.status, ['error', 'skipped'])))
      .returning({ id: shopifyCompanyPushes.id });
    return rows.length;
  }

  /** GIDs de las empresas con un cambio del ERP que aún no llegó a la tienda (la importación no las pisa). */
  async pendingGids(shopId: number, tx: Executor = this.db): Promise<Set<string>> {
    const rows = await tx
      .select({ gid: companies.shopifyGid })
      .from(shopifyCompanyPushes)
      .innerJoin(companies, eq(companies.id, shopifyCompanyPushes.companyId))
      .where(and(eq(shopifyCompanyPushes.shopId, shopId), inArray(shopifyCompanyPushes.status, ['pending', 'processing', 'error']), isNotNull(companies.shopifyGid)));
    return new Set(rows.map((r) => r.gid!));
  }

  /** Todo lo de la empresa, también lo quitado (hay que quitarlo en Shopify). */
  async tree(companyId: number): Promise<CompanyTree | undefined> {
    const [company] = await this.db.select().from(companies).where(eq(companies.id, companyId));
    if (!company) return undefined;
    const [locations, contacts] = await Promise.all([
      this.db.select().from(companyLocations).where(eq(companyLocations.companyId, companyId)).orderBy(asc(companyLocations.id)),
      this.db
        .select({ contact: companyContacts, customerGid: customers.shopifyGid, customerName: customers.displayName })
        .from(companyContacts)
        .innerJoin(customers, eq(customers.id, companyContacts.customerId))
        .where(eq(companyContacts.companyId, companyId))
        .orderBy(asc(companyContacts.id)),
    ]);
    const roles = contacts.length
      ? await this.db
          .select()
          .from(companyContactRoleAssignments)
          .where(
            inArray(
              companyContactRoleAssignments.contactId,
              contacts.map((c) => c.contact.id),
            ),
          )
          .orderBy(asc(companyContactRoleAssignments.id))
      : [];
    return { company, locations, contacts: contacts.map((c) => ({ ...c.contact, customerGid: c.customerGid, customerName: c.customerName })), roles };
  }

  async link(table: 'company' | 'location' | 'contact', id: number, gid: string): Promise<void> {
    if (table === 'company') await this.db.update(companies).set({ shopifyGid: gid }).where(eq(companies.id, id));
    else if (table === 'location') await this.db.update(companyLocations).set({ shopifyGid: gid }).where(eq(companyLocations.id, id));
    else await this.db.update(companyContacts).set({ shopifyGid: gid }).where(eq(companyContacts.id, id));
  }

  async linkRole(id: number, gid: string, roleGid: string): Promise<void> {
    await this.db.update(companyContactRoleAssignments).set({ shopifyGid: gid, roleGid }).where(eq(companyContactRoleAssignments.id, id));
  }

  async purge(table: 'company' | 'location' | 'contact' | 'role', id: number): Promise<void> {
    if (table === 'company') await this.db.delete(companies).where(eq(companies.id, id));
    else if (table === 'location') await this.db.delete(companyLocations).where(eq(companyLocations.id, id));
    else if (table === 'contact') await this.db.delete(companyContacts).where(eq(companyContacts.id, id));
    else await this.db.delete(companyContactRoleAssignments).where(eq(companyContactRoleAssignments.id, id));
  }

  async setMainContactGid(companyId: number, gid: string | null): Promise<void> {
    await this.db.update(companies).set({ mainContactGid: gid }).where(eq(companies.id, companyId));
  }

  // ---------- espejo de Shopify (importación) ----------

  async upsertCompany(tenantId: number, shopId: number, c: CompanySnapshot, tx: Tx): Promise<number> {
    const values = {
      name: c.name,
      externalId: c.externalId,
      note: c.note,
      customerSince: c.customerSince,
      mainContactGid: c.mainContactGid,
      ordersCount: c.ordersCount,
      totalSpent: c.totalSpent,
      currencyCode: c.currencyCode,
      deletedAt: null,
      shopifyCreatedAt: c.createdAt,
      shopifyUpdatedAt: c.updatedAt,
    };
    const [row] = await tx
      .insert(companies)
      .values({ tenantId, shopId, shopifyGid: c.gid, ...values })
      .onConflictDoUpdate({ target: [companies.shopId, companies.shopifyGid], targetWhere: gidSet, set: { ...values, updatedAt: new Date() } })
      .returning({ id: companies.id });
    return row.id;
  }

  async upsertLocation(tenantId: number, shopId: number, companyId: number, l: CompanyLocationSnapshot, tx: Tx): Promise<number> {
    const values = {
      companyId,
      name: l.name,
      externalId: l.externalId,
      phone: l.phone,
      locale: l.locale,
      currencyCode: l.currencyCode,
      note: l.note,
      billingAddress: l.billingAddress,
      shippingAddress: l.shippingAddress,
      paymentTermsTemplateGid: l.paymentTermsTemplateGid,
      checkoutToDraft: l.checkoutToDraft,
      editableShippingAddress: l.editableShippingAddress,
      taxRegistrationId: l.taxRegistrationId,
      taxExempt: l.taxExempt,
      ordersCount: l.ordersCount,
      totalSpent: l.totalSpent,
      deletedAt: null,
      shopifyCreatedAt: l.createdAt,
      shopifyUpdatedAt: l.updatedAt,
    };
    const [row] = await tx
      .insert(companyLocations)
      .values({ tenantId, shopId, shopifyGid: l.gid, ...values })
      .onConflictDoUpdate({ target: [companyLocations.shopId, companyLocations.shopifyGid], targetWhere: gidSet, set: { ...values, updatedAt: new Date() } })
      .returning({ id: companyLocations.id });
    return row.id;
  }

  private async upsertContact(
    tenantId: number,
    shopId: number,
    values: { companyId: number; customerId: number; gid: string; title: string | null; locale: string | null; createdAt: Date; updatedAt: Date },
    tx: Tx,
  ): Promise<number> {
    const set = {
      companyId: values.companyId,
      customerId: values.customerId,
      title: values.title,
      locale: values.locale,
      deletedAt: null,
      shopifyCreatedAt: values.createdAt,
      shopifyUpdatedAt: values.updatedAt,
    };
    const [row] = await tx
      .insert(companyContacts)
      .values({ tenantId, shopId, shopifyGid: values.gid, ...set })
      .onConflictDoUpdate({ target: [companyContacts.shopId, companyContacts.shopifyGid], targetWhere: gidSet, set: { ...set, updatedAt: new Date() } })
      .returning({ id: companyContacts.id });
    return row.id;
  }

  private async upsertRole(tenantId: number, contactId: number, locationId: number, r: { gid: string; roleGid: string; roleName: string }, tx: Tx): Promise<void> {
    const set = { locationId, roleGid: r.roleGid, roleName: r.roleName, deletedAt: null };
    // Un contacto tiene un solo rol por sucursal: si Shopify lo cambió, el anterior se va.
    await tx
      .delete(companyContactRoleAssignments)
      .where(
        and(
          eq(companyContactRoleAssignments.contactId, contactId),
          eq(companyContactRoleAssignments.locationId, locationId),
          sql`${companyContactRoleAssignments.shopifyGid} is distinct from ${r.gid}`,
        ),
      );
    await tx
      .insert(companyContactRoleAssignments)
      .values({ tenantId, contactId, shopifyGid: r.gid, ...set })
      .onConflictDoUpdate({
        target: [companyContactRoleAssignments.contactId, companyContactRoleAssignments.shopifyGid],
        targetWhere: gidSet,
        set: { ...set, updatedAt: new Date() },
      });
  }

  /** El contacto principal que dice Shopify (por GID) -> main_contact_id. */
  async resolveMainContact(companyId: number, tx: Tx): Promise<void> {
    await tx.execute(sql`
      update companies set main_contact_id = (
        select cc.id from company_contacts cc
        where cc.company_id = companies.id and cc.shopify_gid = companies.main_contact_gid and cc.deleted_at is null
      )
      where id = ${companyId}`);
  }

  /**
   * Empresas del cliente en espejo (desde la ficha del cliente en Shopify): las que ya no tiene se quitan.
   * Las empresas con un cambio del ERP aún sin enviar no se tocan.
   */
  async saveContacts(tenantId: number, shopId: number, customerId: number, contacts: CompanyContactSnapshot[], pending: Set<string>, tx: Tx): Promise<void> {
    const kept: number[] = [];
    for (const contact of contacts) {
      if (pending.has(contact.company.gid)) continue;
      const companyId = await this.upsertCompany(tenantId, shopId, contact.company, tx);
      const contactId = await this.upsertContact(tenantId, shopId, { companyId, customerId, ...contact }, tx);
      kept.push(contactId);
      const roleGids: string[] = [];
      for (const role of contact.roles) {
        const locationId = await this.upsertLocation(tenantId, shopId, companyId, role.location, tx);
        await this.upsertRole(tenantId, contactId, locationId, role, tx);
        roleGids.push(role.gid);
      }
      if (contact.rolesComplete) await this.removeMissingRoles(contactId, roleGids, tx);
      await this.resolveMainContact(companyId, tx);
    }
    const stale = await tx
      .select({ id: companyContacts.id, companyId: companyContacts.companyId })
      .from(companyContacts)
      .innerJoin(companies, eq(companies.id, companyContacts.companyId))
      .where(
        and(
          eq(companyContacts.customerId, customerId),
          eq(companyContacts.shopId, shopId),
          isNotNull(companyContacts.shopifyGid),
          kept.length ? notInArray(companyContacts.id, kept) : undefined,
          pending.size ? notInArray(companies.shopifyGid, [...pending]) : undefined,
        ),
      );
    if (stale.length) {
      await tx.delete(companyContacts).where(
        inArray(
          companyContacts.id,
          stale.map((s) => s.id),
        ),
      );
      for (const companyId of new Set(stale.map((s) => s.companyId))) await this.resolveMainContact(companyId, tx);
    }
  }

  /**
   * Contactos de una empresa (desde la empresa en Shopify). Los clientes que el ERP aún no tiene se saltan.
   * Con `complete`, los contactos que ya no están se quitan.
   */
  async saveMembers(tenantId: number, shopId: number, companyId: number, members: CompanyMemberSnapshot[], complete: boolean, tx: Tx): Promise<void> {
    const customerIds = await this.customerIdsByGid(
      shopId,
      members.map((m) => m.customerGid),
      tx,
    );
    const locationIds = await this.locationIdsByGid(companyId, tx);
    const kept: number[] = [];
    for (const m of members) {
      const customerId = customerIds.get(m.customerGid);
      if (!customerId) continue;
      const contactId = await this.upsertContact(tenantId, shopId, { companyId, customerId, ...m }, tx);
      kept.push(contactId);
      const roleGids: string[] = [];
      for (const role of m.roles) {
        const locationId = locationIds.get(role.locationGid);
        if (!locationId) continue;
        await this.upsertRole(tenantId, contactId, locationId, role, tx);
        roleGids.push(role.gid);
      }
      if (m.rolesComplete) await this.removeMissingRoles(contactId, roleGids, tx);
    }
    if (complete) {
      await tx
        .delete(companyContacts)
        .where(and(eq(companyContacts.companyId, companyId), isNotNull(companyContacts.shopifyGid), kept.length ? notInArray(companyContacts.id, kept) : undefined));
    }
    await this.resolveMainContact(companyId, tx);
  }

  private async removeMissingRoles(contactId: number, gids: string[], tx: Tx): Promise<void> {
    await tx
      .delete(companyContactRoleAssignments)
      .where(
        and(
          eq(companyContactRoleAssignments.contactId, contactId),
          isNotNull(companyContactRoleAssignments.shopifyGid),
          gids.length ? notInArray(companyContactRoleAssignments.shopifyGid, gids) : undefined,
        ),
      );
  }

  private async customerIdsByGid(shopId: number, gids: string[], tx: Tx): Promise<Map<string, number>> {
    if (gids.length === 0) return new Map();
    const rows = await tx
      .select({ id: customers.id, gid: customers.shopifyGid })
      .from(customers)
      .where(and(eq(customers.shopId, shopId), inArray(customers.shopifyGid, gids)));
    return new Map(rows.map((r) => [r.gid!, r.id]));
  }

  private async locationIdsByGid(companyId: number, tx: Tx): Promise<Map<string, number>> {
    const rows = await tx
      .select({ id: companyLocations.id, gid: companyLocations.shopifyGid })
      .from(companyLocations)
      .where(and(eq(companyLocations.companyId, companyId), isNotNull(companyLocations.shopifyGid)));
    return new Map(rows.map((r) => [r.gid!, r.id]));
  }

  /** Crédito en tienda del cliente en espejo. */
  async saveCredit(tenantId: number, shopId: number, customerId: number, accounts: StoreCreditSnapshot[], tx: Tx): Promise<void> {
    for (const a of accounts) {
      const values = { customerId, balance: a.balance, currencyCode: a.currencyCode, shopifyCreatedAt: a.createdAt };
      await tx
        .insert(customerStoreCreditAccounts)
        .values({ tenantId, shopId, shopifyGid: a.gid, ...values })
        .onConflictDoUpdate({
          target: [customerStoreCreditAccounts.shopId, customerStoreCreditAccounts.shopifyGid],
          set: { ...values, updatedAt: new Date() },
        });
    }
    await tx.delete(customerStoreCreditAccounts).where(
      and(
        eq(customerStoreCreditAccounts.customerId, customerId),
        accounts.length
          ? notInArray(
              customerStoreCreditAccounts.shopifyGid,
              accounts.map((a) => a.gid),
            )
          : undefined,
      ),
    );
  }

  /** Empresas de la tienda que ya no están en Shopify (importación completa). Las que el ERP aún no envió se quedan. */
  async removeMissingCompanies(shopId: number, seen: Set<string>, pending: Set<string>, tx: Tx): Promise<number> {
    const rows = await tx
      .select({ id: companies.id, gid: companies.shopifyGid })
      .from(companies)
      .where(and(eq(companies.shopId, shopId), isNotNull(companies.shopifyGid)));
    const gone = rows.filter((r) => !seen.has(r.gid!) && !pending.has(r.gid!)).map((r) => r.id);
    if (gone.length > 0) await tx.delete(companies).where(inArray(companies.id, gone));
    return gone.length;
  }

  /** Sucursales de una empresa que ya no están en Shopify (se borran con sus permisos). */
  async removeMissingLocations(companyId: number, seen: string[], tx: Tx): Promise<void> {
    await tx
      .delete(companyLocations)
      .where(and(eq(companyLocations.companyId, companyId), isNotNull(companyLocations.shopifyGid), seen.length ? notInArray(companyLocations.shopifyGid, seen) : undefined));
  }
}
