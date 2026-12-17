import { Inject, Injectable } from '@nestjs/common';
import { type CustomerAddressData, type CustomersQuery, type EmailMarketingState, likePattern, type SmsMarketingState } from '@erp/contracts';
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, notInArray, or, type SQL, sql } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../shared/database/database.module.js';
import { auditLogs } from '../audit/audit.schema.js';
import { tenants, users } from '../identity/identity.schema.js';
import { shops } from '../shops/shops.schema.js';
import { shopifyCustomerPushes, shopifySyncStates } from '../sync/infrastructure/persistence/sync.schema.js';
import { customerAddresses, customerEmailMarketingConsent, customerProfiles, customers, customerSmsMarketingConsent } from './customers.schema.js';

type Executor = Database | Tx;
export type CustomerRow = typeof customers.$inferSelect;
export type CustomerAddressRow = typeof customerAddresses.$inferSelect;
type CustomerValues = Omit<typeof customers.$inferInsert, 'id' | 'tenantId' | 'createdAt' | 'updatedAt'>;
type AddressValues = Omit<CustomerAddressData, 'id' | 'isDefault'> & { id?: number; shopifyGid?: string | null; country?: string | null };

export type Consent<S> = { state: S; optInLevel: string | null; updatedAt: Date | null; collectedFrom?: string | null };

/** Cliente tal como está en Shopify (ya traducido), para guardarlo en el ERP. */
export type CustomerSnapshot = {
  gid: string;
  legacyId: number | null;
  values: Pick<
    CustomerValues,
    | 'firstName'
    | 'lastName'
    | 'email'
    | 'phone'
    | 'displayName'
    | 'locale'
    | 'state'
    | 'verifiedEmail'
    | 'taxExempt'
    | 'taxExemptions'
    | 'tags'
    | 'note'
    | 'numberOfOrders'
    | 'amountSpent'
    | 'amountSpentCurrency'
  >;
  /** Alta en Shopify ("Cliente desde" y el filtro customer_added_date de los segmentos). */
  createdAt: Date;
  updatedAt: Date;
  emailConsent: Consent<EmailMarketingState> | null;
  smsConsent: Consent<SmsMarketingState> | null;
  addresses: (AddressValues & { shopifyGid: string })[];
  defaultAddressGid: string | null;
};

const alive = (tenantId: number) => and(eq(customers.tenantId, tenantId), isNull(customers.deletedAt));

@Injectable()
export class CustomersRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  // ---------- lectura ----------

  /**
   * Una página de la lista (más recientes primero). `shopId`: solo los de esa tienda. `allowedShopIds`: un usuario
   * limitado a ciertas tiendas ve sus clientes y los que son solo del ERP.
   */
  async listPage(tenantId: number, query: Pick<CustomersQuery, 'q' | 'page' | 'pageSize'>, shopId: number | undefined, allowedShopIds: number[] | null, extra?: SQL) {
    const filters: (SQL | undefined)[] = [alive(tenantId), extra];
    if (shopId) filters.push(eq(customers.shopId, shopId));
    else if (allowedShopIds) filters.push(or(isNull(customers.shopId), allowedShopIds.length ? inArray(customers.shopId, allowedShopIds) : sql`false`));
    if (query.q) {
      const pattern = likePattern(query.q);
      filters.push(sql`(${customers.displayName} ilike ${pattern} or ${customers.email} ilike ${pattern} or ${customers.phone} ilike ${pattern})`);
    }
    const where = and(...filters);
    const [items, [{ total }]] = await Promise.all([
      this.db
        .select({
          id: customers.id,
          displayName: customers.displayName,
          email: customers.email,
          phone: customers.phone,
          note: customers.note,
          numberOfOrders: customers.numberOfOrders,
          amountSpent: customers.amountSpent,
          currency: customers.amountSpentCurrency,
          emailMarketingState: customerEmailMarketingConsent.marketingState,
          city: customerAddresses.city,
          province: customerAddresses.province,
          countryCode: customerAddresses.countryCode,
          shopId: shops.id,
          shopName: shops.name,
        })
        .from(customers)
        .leftJoin(customerEmailMarketingConsent, eq(customerEmailMarketingConsent.customerId, customers.id))
        .leftJoin(customerAddresses, eq(customerAddresses.id, customers.defaultAddressId))
        .leftJoin(shops, eq(shops.id, customers.shopId))
        .where(where)
        .orderBy(desc(customers.createdAt), desc(customers.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize),
      this.db.select({ total: count() }).from(customers).where(where),
    ]);
    return { items, total };
  }

  async findById(tenantId: number, id: number, opts: { deleted?: boolean } = {}, tx: Executor = this.db): Promise<CustomerRow | undefined> {
    const [row] = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.tenantId, tenantId), eq(customers.id, id), opts.deleted ? undefined : isNull(customers.deletedAt)))
      .limit(1);
    return row;
  }

  addresses(customerId: number, tx: Executor = this.db): Promise<CustomerAddressRow[]> {
    return tx.select().from(customerAddresses).where(eq(customerAddresses.customerId, customerId)).orderBy(asc(customerAddresses.id));
  }

  async consents(customerId: number, tx: Executor = this.db) {
    const [[email], [sms]] = await Promise.all([
      tx.select().from(customerEmailMarketingConsent).where(eq(customerEmailMarketingConsent.customerId, customerId)).limit(1),
      tx.select().from(customerSmsMarketingConsent).where(eq(customerSmsMarketingConsent.customerId, customerId)).limit(1),
    ]);
    return { email: email ?? null, sms: sms ?? null };
  }

  async shop(tenantId: number, shopId: number): Promise<{ id: number; name: string; connected: boolean; currency: string; scopes: string[] } | undefined> {
    const [row] = await this.db
      .select({
        id: shops.id,
        name: shops.name,
        connected: sql<boolean>`${shops.status} = 'installed'`,
        currency: shops.currencyCode,
        scopes: sql<string[]>`coalesce(${shops.grantedScopes}, '{}')`,
      })
      .from(shops)
      .where(and(eq(shops.tenantId, tenantId), eq(shops.id, shopId)))
      .limit(1);
    return row;
  }

  async shopIdByHandle(tenantId: number, handle: string): Promise<number | undefined> {
    const [row] = await this.db
      .select({ id: shops.id })
      .from(shops)
      .where(and(eq(shops.tenantId, tenantId), eq(shops.handle, handle)))
      .limit(1);
    return row?.id;
  }

  async reportingCurrency(tenantId: number): Promise<string> {
    const [row] = await this.db.select({ currency: tenants.reportingCurrency }).from(tenants).where(eq(tenants.id, tenantId)).limit(1);
    return row?.currency ?? 'USD';
  }

  async pushOf(customerId: number) {
    const [row] = await this.db.select().from(shopifyCustomerPushes).where(eq(shopifyCustomerPushes.customerId, customerId)).limit(1);
    return row;
  }

  /** Cambios hechos en el ERP (de la auditoría), lo más reciente primero. */
  auditTrail(tenantId: number, customerId: number, limit: number) {
    return this.db
      .select({
        at: auditLogs.createdAt,
        action: auditLogs.action,
        user: sql<string | null>`nullif(trim(concat_ws(' ', ${users.firstName}, ${users.lastName})), '')`,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.userId))
      .where(and(eq(auditLogs.tenantId, tenantId), eq(auditLogs.entityType, 'Customer'), eq(auditLogs.entityId, customerId)))
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(limit);
  }

  // ---------- escritura (ERP) ----------

  async insert(values: CustomerValues & { tenantId: number; createdAt?: Date }, tx: Tx): Promise<CustomerRow> {
    const [row] = await tx.insert(customers).values(values).returning();
    return row;
  }

  /** Guarda si la versión coincide (control de concurrencia); undefined si otra persona guardó antes. */
  async update(tenantId: number, id: number, version: number | undefined, values: Partial<CustomerValues>, tx: Tx): Promise<CustomerRow | undefined> {
    const [row] = await tx
      .update(customers)
      .set({ ...values, version: sql`${customers.version} + 1` })
      .where(and(alive(tenantId), eq(customers.id, id), version === undefined ? undefined : eq(customers.version, version)))
      .returning();
    return row;
  }

  /**
   * Deja las direcciones como `list` (las que traen id se actualizan, las nuevas se crean, las que faltan se borran)
   * y marca la predeterminada. Devuelve las filas en el orden de `list`.
   */
  async replaceAddresses(tenantId: number, customerId: number, list: AddressValues[], defaultIndex: number, tx: Tx): Promise<CustomerAddressRow[]> {
    const keep = list.flatMap((a) => (a.id ? [a.id] : []));
    await tx
      .delete(customerAddresses)
      .where(and(eq(customerAddresses.customerId, customerId), keep.length ? notInArray(customerAddresses.id, keep) : undefined));
    const saved: CustomerAddressRow[] = [];
    for (const { id, ...values } of list) {
      const [row] = id
        ? await tx
            .update(customerAddresses)
            .set(values)
            .where(and(eq(customerAddresses.id, id), eq(customerAddresses.customerId, customerId)))
            .returning()
        : await tx
            .insert(customerAddresses)
            .values({ ...values, tenantId, customerId })
            .returning();
      if (row) saved.push(row);
    }
    const defaultId = saved[defaultIndex]?.id ?? saved[0]?.id ?? null;
    await tx.update(customers).set({ defaultAddressId: defaultId }).where(eq(customers.id, customerId));
    return saved;
  }

  /** Direcciones del cliente que no son suyas (ids ajenos en el formulario). */
  async foreignAddressIds(customerId: number, ids: number[], tx: Tx): Promise<number[]> {
    if (ids.length === 0) return [];
    const own = await tx
      .select({ id: customerAddresses.id })
      .from(customerAddresses)
      .where(and(eq(customerAddresses.customerId, customerId), inArray(customerAddresses.id, ids)));
    const mine = new Set(own.map((r) => r.id));
    return ids.filter((id) => !mine.has(id));
  }

  async setEmailConsent(tenantId: number, customerId: number, consent: Consent<EmailMarketingState> | null, tx: Tx): Promise<void> {
    if (!consent) {
      await tx.delete(customerEmailMarketingConsent).where(eq(customerEmailMarketingConsent.customerId, customerId));
      return;
    }
    const values = { marketingState: consent.state, marketingOptInLevel: consent.optInLevel, consentUpdatedAt: consent.updatedAt };
    await tx
      .insert(customerEmailMarketingConsent)
      .values({ customerId, tenantId, ...values })
      .onConflictDoUpdate({ target: customerEmailMarketingConsent.customerId, set: values });
  }

  async setSmsConsent(tenantId: number, customerId: number, consent: Consent<SmsMarketingState> | null, tx: Tx): Promise<void> {
    if (!consent) {
      await tx.delete(customerSmsMarketingConsent).where(eq(customerSmsMarketingConsent.customerId, customerId));
      return;
    }
    const values = {
      marketingState: consent.state,
      marketingOptInLevel: consent.optInLevel,
      consentCollectedFrom: consent.collectedFrom ?? null,
      consentUpdatedAt: consent.updatedAt,
    };
    await tx
      .insert(customerSmsMarketingConsent)
      .values({ customerId, tenantId, ...values })
      .onConflictDoUpdate({ target: customerSmsMarketingConsent.customerId, set: values });
  }

  async softDelete(tenantId: number, ids: number[], tx: Tx) {
    return tx
      .update(customers)
      .set({ deletedAt: new Date() })
      .where(and(alive(tenantId), inArray(customers.id, ids)))
      .returning({ id: customers.id, displayName: customers.displayName, email: customers.email, shopId: customers.shopId, customerProfileId: customers.customerProfileId });
  }

  /** Pone en cola el envío del cliente a su tienda (una fila por cliente; se envía su estado actual). */
  async enqueuePush(tenantId: number, shopId: number, customerId: number, tx: Tx): Promise<void> {
    await tx
      .insert(shopifyCustomerPushes)
      .values({ tenantId, shopId, customerId })
      .onConflictDoUpdate({
        target: shopifyCustomerPushes.customerId,
        set: { revision: sql`${shopifyCustomerPushes.revision} + 1`, status: 'pending', attempts: 0, nextAttemptAt: sql`now()`, lastError: null },
      });
  }

  // ---------- perfiles (la misma persona en varias tiendas) ----------

  /** Une el cliente a la ficha de la persona: por email y, si no tiene, por teléfono (se crea si no existe). */
  async linkProfile(tenantId: number, customerId: number, tx: Tx): Promise<void> {
    const [c] = await tx.select().from(customers).where(eq(customers.id, customerId)).limit(1);
    if (!c) return;
    const email = c.email?.toLowerCase() ?? null;
    const by = email ? eq(customerProfiles.primaryEmail, email) : c.phone ? eq(customerProfiles.primaryPhone, c.phone) : undefined;
    let profileId: number | null = null;
    if (by) {
      const [found] = await tx
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(and(eq(customerProfiles.tenantId, tenantId), by))
        .orderBy(asc(customerProfiles.id))
        .limit(1);
      profileId =
        found?.id ??
        (
          await tx
            .insert(customerProfiles)
            .values({
              tenantId,
              primaryEmail: email,
              primaryPhone: c.phone,
              firstName: c.firstName,
              lastName: c.lastName,
              mergeMethod: email ? 'auto_email' : 'auto_phone',
            })
            .returning({ id: customerProfiles.id })
        )[0].id;
    }
    if (profileId !== c.customerProfileId) await tx.update(customers).set({ customerProfileId: profileId }).where(eq(customers.id, customerId));
    await this.refreshProfiles(tenantId, [profileId, c.customerProfileId], tx);
  }

  /** Recalcula pedidos e importe de por vida (el importe: solo lo gastado en la moneda de reporte de la empresa). */
  async refreshProfiles(tenantId: number, ids: (number | null)[], tx: Tx): Promise<void> {
    const list = [...new Set(ids.filter((id): id is number => id !== null))];
    if (list.length === 0) return;
    await tx.execute(sql`
      update ${customerProfiles} p set
        lifetime_orders = coalesce(s.orders, 0),
        lifetime_spent = coalesce(s.spent, 0),
        updated_at = now()
      from (select p2.id,
              (select sum(c.number_of_orders) from customers c where c.customer_profile_id = p2.id and c.deleted_at is null) as orders,
              (select sum(c.amount_spent) from customers c join tenants t on t.id = c.tenant_id
                 where c.customer_profile_id = p2.id and c.deleted_at is null and c.amount_spent_currency = t.reporting_currency) as spent
            from customer_profiles p2 where p2.tenant_id = ${tenantId} and p2.id in (${sql.join(list, sql`, `)})) s
      where p.id = s.id`);
  }

  // ---------- Shopify -> ERP ----------

  /**
   * Qué incluyó la última carga completa de clientes de la tienda (null = nunca se hizo). Si ahora se puede
   * traer más (ej. B2B o crédito), la sincronización los vuelve a traer completos.
   */
  async customersImportKey(shopId: number): Promise<string | null> {
    const [row] = await this.db
      .select({ at: shopifySyncStates.customersImportedAt, key: shopifySyncStates.customersImportKey })
      .from(shopifySyncStates)
      .where(eq(shopifySyncStates.shopId, shopId));
    return row?.at ? row.key : null;
  }

  async markCustomersImported(tenantId: number, shopId: number, key: string): Promise<void> {
    await this.db
      .insert(shopifySyncStates)
      .values({ tenantId, shopId, customersImportedAt: new Date(), customersImportKey: key })
      .onConflictDoUpdate({
        target: shopifySyncStates.shopId,
        set: { customersImportedAt: new Date(), customersImportKey: key, updatedAt: new Date() },
      });
  }

  /** Vínculos de la tienda: GID -> cliente del ERP. */
  async byGids(shopId: number, gids: string[], tx: Executor = this.db): Promise<Map<string, CustomerRow>> {
    if (gids.length === 0) return new Map();
    const rows = await tx
      .select()
      .from(customers)
      .where(and(eq(customers.shopId, shopId), inArray(customers.shopifyGid, gids)));
    return new Map(rows.map((r) => [r.shopifyGid!, r]));
  }

  /** Clientes con cambios del ERP que aún no llegan a la tienda: Shopify no los pisa. */
  async withPendingPush(shopId: number, customerIds: number[], tx: Executor = this.db): Promise<Set<number>> {
    if (customerIds.length === 0) return new Set();
    const rows = await tx
      .select({ id: shopifyCustomerPushes.customerId })
      .from(shopifyCustomerPushes)
      .where(
        and(
          eq(shopifyCustomerPushes.shopId, shopId),
          inArray(shopifyCustomerPushes.customerId, customerIds),
          inArray(shopifyCustomerPushes.status, ['pending', 'processing', 'error']),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Guarda el cliente de Shopify (crea o actualiza por GID; uno eliminado en el ERP que sigue en Shopify revive).
   * Devuelve si se creó y su id.
   */
  async saveSnapshot(tenantId: number, shopId: number, snap: CustomerSnapshot, existing: CustomerRow | undefined, tx: Tx) {
    const values = { ...snap.values, shopifyLegacyId: snap.legacyId, shopifyUpdatedAt: snap.updatedAt, createdAt: snap.createdAt, deletedAt: null };
    let id: number;
    if (existing) {
      await tx
        .update(customers)
        .set({ ...values, version: sql`${customers.version} + 1` })
        .where(eq(customers.id, existing.id));
      id = existing.id;
    } else {
      id = (await this.insert({ tenantId, shopId, shopifyGid: snap.gid, ...values }, tx)).id;
    }
    // Direcciones en espejo (se emparejan por GID para conservar sus ids).
    const current = existing ? await this.addresses(id, tx) : [];
    const byGid = new Map(current.filter((a) => a.shopifyGid).map((a) => [a.shopifyGid!, a.id]));
    const list = snap.addresses.map((a) => ({ ...a, id: byGid.get(a.shopifyGid) }));
    const defaultIndex = Math.max(0, snap.addresses.findIndex((a) => a.shopifyGid === snap.defaultAddressGid));
    await this.replaceAddresses(tenantId, id, list, defaultIndex, tx);
    await this.setEmailConsent(tenantId, id, snap.emailConsent, tx);
    await this.setSmsConsent(tenantId, id, snap.smsConsent, tx);
    await this.linkProfile(tenantId, id, tx);
    return { id, created: !existing };
  }

  /** Importación completa: los vinculados que ya no están en Shopify se eliminaron allí (también aquí). */
  async removeMissing(tenantId: number, shopId: number, seen: Set<string>, tx: Tx): Promise<number> {
    const linked = await tx
      .select({ id: customers.id, gid: customers.shopifyGid, profileId: customers.customerProfileId })
      .from(customers)
      .where(and(alive(tenantId), eq(customers.shopId, shopId), isNotNull(customers.shopifyGid)));
    const gone = linked.filter((c) => !seen.has(c.gid!));
    if (gone.length === 0) return 0;
    const pending = await this.withPendingPush(
      shopId,
      gone.map((c) => c.id),
      tx,
    );
    const remove = gone.filter((c) => !pending.has(c.id));
    if (remove.length === 0) return 0;
    await tx
      .update(customers)
      .set({ deletedAt: new Date() })
      .where(
        inArray(
          customers.id,
          remove.map((c) => c.id),
        ),
      );
    await this.refreshProfiles(
      tenantId,
      remove.map((c) => c.profileId),
      tx,
    );
    return remove.length;
  }

  // ---------- ERP -> Shopify ----------

  /** Tras crearlo en la tienda: queda vinculado a su Customer. */
  async linkToShopify(customerId: number, gid: string, legacyId: number | null, updatedAt: Date, tx: Tx): Promise<void> {
    await tx.update(customers).set({ shopifyGid: gid, shopifyLegacyId: legacyId, shopifyUpdatedAt: updatedAt }).where(eq(customers.id, customerId));
  }

  async linkAddress(addressId: number, gid: string, tx: Executor = this.db): Promise<void> {
    await tx.update(customerAddresses).set({ shopifyGid: gid }).where(eq(customerAddresses.id, addressId));
  }

  async setShopifyUpdatedAt(customerId: number, updatedAt: Date, tx: Executor = this.db): Promise<void> {
    await tx.update(customers).set({ shopifyUpdatedAt: updatedAt }).where(eq(customers.id, customerId));
  }
}
