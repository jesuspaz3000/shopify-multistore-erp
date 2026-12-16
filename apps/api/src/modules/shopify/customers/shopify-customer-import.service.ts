import { Injectable } from '@nestjs/common';
import { CustomersRepository } from '../../customers/index.js';
import { updatedSince } from '../import/shopify-import.queries.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { toCustomerSnapshot } from './shopify-customer.mapper.js';
import { CUSTOMERS_QUERY, type ShopifyCustomer } from './shopify-customer.queries.js';

export type CustomerImportResult = { total: number; created: number; updated: number };

type Page = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ShopifyCustomer[] };

/** ¿La app puede leer clientes en esa tienda? (read_customers o write_customers). */
export const canReadCustomers = (scopes: readonly string[]) => scopes.includes('read_customers') || scopes.includes('write_customers');

/**
 * Trae los clientes de una tienda al ERP (en espejo: datos, direcciones y suscripciones). Lo que el ERP aún no
 * envió a la tienda no se pisa. Sin `since` es una importación completa: los que ya no están en Shopify se eliminan.
 */
@Injectable()
export class ShopifyCustomerImportService {
  constructor(
    private readonly connection: ShopifyConnectionService,
    private readonly customers: CustomersRepository,
  ) {}

  /** null si la app no tiene permiso para leer clientes en la tienda. */
  async importCustomers(tenantId: number, shopId: number, since?: Date): Promise<CustomerImportResult | null> {
    const shop = await this.customers.shop(tenantId, shopId);
    if (!shop || !canReadCustomers(shop.scopes)) return null;
    // Permisos recién dados: la primera vez se traen todos, no solo los que cambiaron desde la última revisión.
    if (since && !(await this.customers.customersImported(shopId))) since = undefined;
    const result: CustomerImportResult = { total: 0, created: 0, updated: 0 };
    const seen = new Set<string>();
    let after: string | null = null;
    do {
      const { customers: page }: { customers: Page } = await this.connection.graphql<{ customers: Page }>(tenantId, shopId, CUSTOMERS_QUERY, {
        after,
        query: since ? updatedSince(since) : null,
      });
      await this.savePage(tenantId, shopId, page.nodes, result);
      for (const node of page.nodes) seen.add(node.id);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);
    if (!since) {
      await this.customers.transaction((tx) => this.customers.removeMissing(tenantId, shopId, seen, tx));
      await this.customers.markCustomersImported(tenantId, shopId);
    }
    return result;
  }

  /** Un cliente recién leído de Shopify (ej. tras enviarlo): queda igual que allí. */
  async saveOne(tenantId: number, shopId: number, node: ShopifyCustomer): Promise<void> {
    await this.savePage(tenantId, shopId, [node], { total: 0, created: 0, updated: 0 }, { force: true });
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
      if (current && pending.has(current.id)) continue; // el ERP manda hasta que su cambio llegue a la tienda
      const snapshot = toCustomerSnapshot(node);
      const unchanged = current && !current.deletedAt && current.shopifyUpdatedAt && current.shopifyUpdatedAt >= snapshot.updatedAt;
      if (unchanged && !opts.force) continue;
      const { created } = await this.customers.transaction((tx) => this.customers.saveSnapshot(tenantId, shopId, snapshot, current, tx));
      if (created) result.created++;
      else result.updated++;
    }
  }
}
