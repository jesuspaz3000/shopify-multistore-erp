import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, inArray, isNull, or, type SQL, sql } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import { productOutOfStock } from '../catalog/index.js';
import { products } from '../catalog/infrastructure/persistence/catalog.schema.js';
import { customers } from '../customers/customers.schema.js';
import { locations } from '../inventory/infrastructure/persistence/inventory.schema.js';
import { shops } from '../shops/shops.schema.js';

export type HomeShopRow = { id: number; handle: string; name: string; status: string; grantedScopes: string[] | null };

/** Conteos del ERP para el inicio (solo lectura, con los mismos filtros de tienda que sus listas). */
@Injectable()
export class HomeRepository {
  constructor(@Inject(DB) private readonly db: Database) {}

  shops(tenantId: number): Promise<HomeShopRow[]> {
    return this.db
      .select({ id: shops.id, handle: shops.handle, name: shops.name, status: shops.status, grantedScopes: shops.grantedScopes })
      .from(shops)
      .where(eq(shops.tenantId, tenantId))
      .orderBy(shops.id);
  }

  /** Productos vigentes; con tienda, los vinculados a ella o importados desde ella (como la lista de productos). */
  async products(tenantId: number, shopId?: number): Promise<{ total: number; active: number; outOfStock: number }> {
    const filters: SQL[] = [eq(products.tenantId, tenantId), isNull(products.deletedAt)];
    if (shopId) {
      filters.push(
        or(
          eq(products.originShopId, shopId),
          sql`exists (select 1 from shopify_resource_links l
            where l.erp_id = "products"."id" and l.resource_type = 'PRODUCT' and l.shop_id = ${shopId} and l.unlinked_at is null)`,
        )!,
      );
    }
    const [row] = await this.db
      .select({
        total: count(),
        active: sql<number>`count(*) filter (where ${products.status} = 'ACTIVE')`.mapWith(Number),
        outOfStock: sql<number>`count(*) filter (where ${productOutOfStock()})`.mapWith(Number),
      })
      .from(products)
      .where(and(...filters));
    return { total: row?.total ?? 0, active: row?.active ?? 0, outOfStock: row?.outOfStock ?? 0 };
  }

  /** Clientes vigentes; un usuario limitado a ciertas tiendas ve los suyos y los que son solo del ERP. */
  async customers(tenantId: number, shopId: number | undefined, allowedShopIds: number[] | null): Promise<number> {
    const filters: (SQL | undefined)[] = [eq(customers.tenantId, tenantId), isNull(customers.deletedAt)];
    if (shopId) filters.push(eq(customers.shopId, shopId));
    else if (allowedShopIds) filters.push(or(isNull(customers.shopId), allowedShopIds.length ? inArray(customers.shopId, allowedShopIds) : sql`false`));
    const [row] = await this.db.select({ total: count() }).from(customers).where(and(...filters));
    return row?.total ?? 0;
  }

  async locations(tenantId: number): Promise<number> {
    const [row] = await this.db
      .select({ total: count() })
      .from(locations)
      .where(and(eq(locations.tenantId, tenantId), isNull(locations.deletedAt), eq(locations.isActive, true)));
    return row?.total ?? 0;
  }
}
