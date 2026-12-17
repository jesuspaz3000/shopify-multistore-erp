import { Injectable } from '@nestjs/common';
import { CustomersRepository, type SegmentSnapshot, SegmentsRepository } from '../../customers/index.js';
import { canReadCustomers } from '../customers/shopify-customer-import.service.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { SEGMENTS_QUERY, type ShopifySegment } from './shopify-segment.queries.js';

type Page<T> = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: T[] };

export type SegmentImportResult = { total: number; created: number; updated: number; removed: number };

export const toSegmentSnapshot = (s: ShopifySegment): SegmentSnapshot => ({
  gid: s.id,
  name: s.name.slice(0, 255),
  query: s.query,
  createdOn: new Date(s.creationDate),
  editedOn: new Date(s.lastEditDate),
});

/**
 * Trae los segmentos de clientes de una tienda (siempre todos: Shopify permite hasta 250 por consulta y son pocos).
 * Lo que el ERP aún no envió a la tienda no se pisa; los que ya no están en Shopify se eliminaron allí.
 */
@Injectable()
export class ShopifySegmentImportService {
  constructor(
    private readonly connection: ShopifyConnectionService,
    private readonly customers: CustomersRepository,
    private readonly segments: SegmentsRepository,
  ) {}

  /** null si la app no puede leer clientes (ni segmentos) en la tienda. */
  async importSegments(tenantId: number, shopId: number): Promise<SegmentImportResult | null> {
    const shop = await this.customers.shop(tenantId, shopId);
    if (!shop || !canReadCustomers(shop.scopes)) return null;
    const nodes: ShopifySegment[] = [];
    let after: string | null = null;
    do {
      const { segments: page }: { segments: Page<ShopifySegment> } = await this.connection.graphql<{ segments: Page<ShopifySegment> }>(
        tenantId,
        shopId,
        SEGMENTS_QUERY,
        { after },
      );
      nodes.push(...page.nodes);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
    } while (after);

    const result: SegmentImportResult = { total: nodes.length, created: 0, updated: 0, removed: 0 };
    await this.segments.transaction(async (tx) => {
      const pending = await this.segments.withPendingPush(shopId, tx);
      const existing = await this.segments.byGids(
        shopId,
        nodes.map((n) => n.id),
        tx,
      );
      for (const node of nodes) {
        const current = existing.get(node.id);
        const snap = toSegmentSnapshot(node);
        if (current && pending.has(current.id)) continue; // el ERP manda hasta que su cambio llegue a la tienda
        if (current && !current.deletedAt && current.shopifyUpdatedAt && current.shopifyUpdatedAt >= snap.editedOn) continue;
        result[await this.segments.saveSnapshot(tenantId, shopId, snap, current, tx)]++;
      }
      result.removed = await this.segments.removeMissing(shopId, new Set(nodes.map((n) => n.id)), pending, tx);
    });
    return result;
  }
}
