import { BadRequestException, Injectable } from '@nestjs/common';
import { CompaniesRepository, CustomersRepository } from '../../customers/index.js';
import { updatedSince } from '../import/shopify-import.queries.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { toCompanySnapshot, toContactSnapshots, toCreditSnapshots, toCustomerSnapshot, toLocationSnapshot, toMemberSnapshots } from './shopify-customer.mapper.js';
import {
  B2B_PROBE_QUERY,
  COMPANIES_QUERY,
  type CustomerExtras,
  customersQuery,
  type ShopifyCompanyWithLocations,
  type ShopifyCustomer,
} from './shopify-customer.queries.js';

export type CustomerImportResult = { total: number; created: number; updated: number };

type Page<T> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] };

/** ¿La app puede leer clientes en esa tienda? (read_customers o write_customers). */
export const canReadCustomers = (scopes: readonly string[]) => scopes.includes('read_customers') || scopes.includes('write_customers');

/** ¿Puede leer el crédito en tienda? (read_store_credit_accounts o write_store_credit_accounts). */
export const canReadStoreCredit = (scopes: readonly string[]) =>
  scopes.includes('read_store_credit_accounts') || scopes.includes('write_store_credit_accounts');

/** Qué trae la carga de clientes: si cambia (ej. se dio el permiso de crédito), se repite completa. */
// v3: se guarda la fecha de alta de Shopify (antes, la de la importación).
// v4: empresas con pedidos, total gastado, condiciones de pago, impuestos y contactos.
const importKey = ({ b2b, credit }: CustomerExtras) => ['v4', b2b && 'b2b', credit && 'credit'].filter(Boolean).join('+');

/**
 * Trae los clientes de una tienda al ERP (en espejo: datos, direcciones y suscripciones), con sus empresas
 * (Shopify B2B, si la tienda lo tiene) y su crédito en tienda (si la app tiene el permiso). Lo que el ERP aún
 * no envió a la tienda no se pisa. Sin `since` es una importación completa: lo que ya no está en Shopify se quita.
 */
@Injectable()
export class ShopifyCustomerImportService {
  constructor(
    private readonly connection: ShopifyConnectionService,
    private readonly customers: CustomersRepository,
    private readonly companies: CompaniesRepository,
  ) {}

  /** null si la app no tiene permiso para leer clientes en la tienda. */
  async importCustomers(tenantId: number, shopId: number, since?: Date): Promise<CustomerImportResult | null> {
    const shop = await this.customers.shop(tenantId, shopId);
    if (!shop || !canReadCustomers(shop.scopes)) return null;
    const extras: CustomerExtras = { b2b: await this.hasB2b(tenantId, shopId), credit: canReadStoreCredit(shop.scopes) };
    const key = importKey(extras);
    // Primera vez, o ahora se puede traer más que antes: se traen todos, no solo los que cambiaron.
    if (since && (await this.customers.customersImportKey(shopId)) !== key) since = undefined;
    const { query, pageSize } = customersQuery(extras);
    const result: CustomerImportResult = { total: 0, created: 0, updated: 0 };
    const seen = new Set<string>();
    let after: string | null = null;
    do {
      const { customers: page }: { customers: Page<ShopifyCustomer> } = await this.connection.graphql<{ customers: Page<ShopifyCustomer> }>(
        tenantId,
        shopId,
        query,
        { first: pageSize, after, query: since ? updatedSince(since) : null },
      );
      await this.savePage(tenantId, shopId, page.nodes, result);
      for (const node of page.nodes) seen.add(node.id);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    // Nombre, nota o contacto principal de una empresa cambian sin tocar el updatedAt del cliente.
    if (extras.b2b) await this.importCompanies(tenantId, shopId, since);
    if (!since) {
      await this.customers.transaction((tx) => this.customers.removeMissing(tenantId, shopId, seen, tx));
      await this.customers.markCustomersImported(tenantId, shopId, key);
    }
    return result;
  }

  /** Un cliente recién leído de Shopify (ej. tras enviarlo): queda igual que allí. */
  async saveOne(tenantId: number, shopId: number, node: ShopifyCustomer): Promise<void> {
    await this.savePage(tenantId, shopId, [node], { total: 0, created: 0, updated: 0 }, { force: true });
  }

  /**
   * ¿La tienda tiene Shopify B2B? Sin acceso, Shopify rechaza cualquier consulta de empresas (y pedirlas
   * junto con los clientes haría fallar toda la importación).
   */
  private async hasB2b(tenantId: number, shopId: number): Promise<boolean> {
    try {
      await this.connection.graphql(tenantId, shopId, B2B_PROBE_QUERY);
      return true;
    } catch (error) {
      if (error instanceof BadRequestException) return false; // error de GraphQL (acceso denegado)
      throw error; // Shopify caído, red, token: que falle como el resto de la sincronización
    }
  }

  /**
   * Empresas de la tienda con sus sucursales y contactos. Las que tienen un cambio del ERP aún sin enviar no se
   * pisan (el ERP manda hasta que llegue a la tienda).
   */
  private async importCompanies(tenantId: number, shopId: number, since?: Date) {
    const seen = new Set<string>();
    const pending = await this.companies.pendingGids(shopId);
    let after: string | null = null;
    do {
      const { companies: page }: { companies: Page<ShopifyCompanyWithLocations> } = await this.connection.graphql<{
        companies: Page<ShopifyCompanyWithLocations>;
      }>(tenantId, shopId, COMPANIES_QUERY, { after, query: since ? updatedSince(since) : null });
      for (const company of page.nodes) {
        seen.add(company.id);
        if (pending.has(company.id)) continue;
        await this.companies.transaction(async (tx) => {
          const companyId = await this.companies.upsertCompany(tenantId, shopId, toCompanySnapshot(company), tx);
          for (const location of company.locations.nodes) await this.companies.upsertLocation(tenantId, shopId, companyId, toLocationSnapshot(location), tx);
          if (!company.locations.pageInfo.hasNextPage) {
            await this.companies.removeMissingLocations(
              companyId,
              company.locations.nodes.map((l) => l.id),
              tx,
            );
          }
          await this.companies.saveMembers(tenantId, shopId, companyId, toMemberSnapshots(company), !company.contacts.pageInfo.hasNextPage, tx);
        });
      }
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    if (!since) await this.companies.transaction((tx) => this.companies.removeMissingCompanies(shopId, seen, pending, tx));
  }

  private async savePage(tenantId: number, shopId: number, nodes: ShopifyCustomer[], result: CustomerImportResult, opts: { force?: boolean } = {}) {
    if (nodes.length === 0) return;
    result.total += nodes.length;
    const existing = await this.customers.byGids(
      shopId,
      nodes.map((n) => n.id),
    );
    const pending = opts.force ? new Set<number>() : await this.customers.withPendingPush(shopId, [...existing.values()].map((c) => c.id));
    for (const node of nodes) {
      const current = existing.get(node.id);
      let customerId = current?.id;
      const snapshot = toCustomerSnapshot(node);
      const unchanged = current && !current.deletedAt && current.shopifyUpdatedAt && current.shopifyUpdatedAt >= snapshot.updatedAt;
      // El ERP manda hasta que su cambio llegue a la tienda; y lo que no cambió no se vuelve a guardar.
      const skip = (current && pending.has(current.id)) || (unchanged && !opts.force);
      if (!skip) {
        const saved = await this.customers.transaction((tx) => this.customers.saveSnapshot(tenantId, shopId, snapshot, current, tx));
        customerId = saved.id;
        if (saved.created) result.created++;
        else result.updated++;
      }
      // Empresas y crédito son solo de Shopify (el ERP no los edita): siempre quedan como allí.
      if (customerId) await this.saveExtras(tenantId, shopId, customerId, node);
    }
  }

  private async saveExtras(tenantId: number, shopId: number, customerId: number, node: ShopifyCustomer) {
    const contacts = toContactSnapshots(node);
    const credit = toCreditSnapshots(node);
    if (!contacts && !credit) return;
    await this.companies.transaction(async (tx) => {
      if (contacts) await this.companies.saveContacts(tenantId, shopId, customerId, contacts, await this.companies.pendingGids(shopId, tx), tx);
      if (credit) await this.companies.saveCredit(tenantId, shopId, customerId, credit, tx);
    });
  }
}
