import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DB, type Database } from '../../shared/database/database.module.js';
import type { TenantContext } from '../../shared/http/request-context.js';
import { shops } from '../shops/shops.schema.js';

/** Filtro "por tienda" de las listas del catálogo. */
@Injectable()
export class ShopAccess {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Id de la tienda por su handle. Que no exista o el usuario no tenga acceso = 404 (no se revela). */
  async resolve(tenant: TenantContext, handle: string | undefined): Promise<number | undefined> {
    if (!handle) return undefined;
    const [shop] = await this.db
      .select({ id: shops.id })
      .from(shops)
      .where(and(eq(shops.tenantId, tenant.tenantId), eq(shops.handle, handle)))
      .limit(1);
    if (!shop || (tenant.allowedShopIds && !tenant.allowedShopIds.includes(shop.id))) throw new NotFoundException('Tienda no encontrada');
    return shop.id;
  }
}
