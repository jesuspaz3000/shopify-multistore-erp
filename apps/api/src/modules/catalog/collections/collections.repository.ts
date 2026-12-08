import { Inject, Injectable } from '@nestjs/common';
import type { CollectionOption } from '@erp/contracts';
import { and, asc, eq, inArray, isNull, like, or } from 'drizzle-orm';
import { DB, type Database, type Tx } from '../../../shared/database/database.module.js';
import { collections, productCollections } from '../infrastructure/persistence/catalog.schema.js';

type Executor = Database | Tx;

const OPTION = { id: collections.id, title: collections.title, handle: collections.handle, type: collections.type };

@Injectable()
export class CollectionsRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.db.transaction(fn);
  }

  /** Colecciones vigentes de la empresa, por nombre. */
  options(tenantId: number, tx: Executor = this.db): Promise<CollectionOption[]> {
    return tx
      .select(OPTION)
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), isNull(collections.deletedAt)))
      .orderBy(asc(collections.title), asc(collections.id));
  }

  /** De las indicadas, las vigentes de la empresa. */
  byIds(tenantId: number, ids: number[], tx: Executor = this.db): Promise<CollectionOption[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return tx
      .select(OPTION)
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), inArray(collections.id, ids), isNull(collections.deletedAt)));
  }

  /** Colecciones vigentes donde está el producto. */
  ofProduct(tenantId: number, productId: number, tx: Executor = this.db): Promise<CollectionOption[]> {
    return tx
      .select(OPTION)
      .from(productCollections)
      .innerJoin(collections, eq(collections.id, productCollections.collectionId))
      .where(and(eq(productCollections.tenantId, tenantId), eq(productCollections.productId, productId), isNull(collections.deletedAt)))
      .orderBy(asc(collections.title));
  }

  async takenHandles(tenantId: number, base: string, tx: Executor = this.db): Promise<Set<string>> {
    const rows = await tx
      .select({ handle: collections.handle })
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), isNull(collections.deletedAt), or(eq(collections.handle, base), like(collections.handle, `${base}-%`))));
    return new Set(rows.map((r) => r.handle));
  }

  async insert(values: typeof collections.$inferInsert, tx: Executor = this.db): Promise<CollectionOption> {
    const [row] = await tx.insert(collections).values(values).returning(OPTION);
    return row;
  }

  /** Reemplaza las colecciones MANUALES del producto (las automáticas no se tocan). */
  async setManual(tenantId: number, productId: number, collectionIds: number[], tx: Tx): Promise<void> {
    const manual = tx
      .select({ id: collections.id })
      .from(collections)
      .where(and(eq(collections.tenantId, tenantId), eq(collections.type, 'MANUAL')));
    await tx
      .delete(productCollections)
      .where(and(eq(productCollections.tenantId, tenantId), eq(productCollections.productId, productId), inArray(productCollections.collectionId, manual)));
    if (collectionIds.length > 0) {
      await tx
        .insert(productCollections)
        .values(collectionIds.map((collectionId) => ({ tenantId, productId, collectionId })))
        .onConflictDoNothing();
    }
  }
}
