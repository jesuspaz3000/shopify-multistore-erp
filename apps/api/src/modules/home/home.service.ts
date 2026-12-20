import { Injectable, NotFoundException } from '@nestjs/common';
import { type HomeOverview, type HomeQuery, missingShopifyScopes } from '@erp/contracts';
import type { TenantContext } from '../../shared/http/request-context.js';
import { hasPermission } from '../identity/index.js';
import { OrdersService } from '../orders/index.js';
import { SyncService } from '../sync/index.js';
import { HomeRepository } from './home.repository.js';

/** Página de inicio: lo pendiente (pedidos, envíos con error, stock, permisos) y los números del negocio. */
@Injectable()
export class HomeService {
  constructor(
    private readonly repo: HomeRepository,
    private readonly orders: OrdersService,
    private readonly sync: SyncService,
  ) {}

  async overview(tenant: TenantContext, query: HomeQuery): Promise<HomeOverview> {
    const all = (await this.repo.shops(tenant.tenantId)).filter((s) => !tenant.allowedShopIds || tenant.allowedShopIds.includes(s.id));
    const visible = query.shop ? all.filter((s) => s.handle === query.shop) : all;
    if (query.shop && visible.length === 0) throw new NotFoundException('Tienda no encontrada');
    const shopId = query.shop ? visible[0]!.id : undefined;
    const can = (p: Parameters<typeof hasPermission>[1]) => hasPermission(tenant.permissions, p);
    const connected = visible.filter((s) => s.status === 'installed');

    const [products, customers, locations, orders, sync] = await Promise.all([
      can('catalog:read') ? this.repo.products(tenant.tenantId, shopId) : null,
      can('customers:read') ? this.repo.customers(tenant.tenantId, shopId, tenant.allowedShopIds).then((total) => ({ total })) : null,
      can('inventory:read') ? this.repo.locations(tenant.tenantId).then((total) => ({ total })) : null,
      can('orders:read') && connected.length > 0 ? this.orders.pendingCounts(tenant, query.shop) : null,
      this.sync.issueCounts(tenant, query.shop),
    ]);

    return {
      shops: {
        total: visible.length,
        connected: connected.length,
        missingScopes: connected
          .map((s) => ({ id: s.id, name: s.name, scopes: missingShopifyScopes(s.grantedScopes ?? []) }))
          .filter((s) => s.scopes.length > 0),
      },
      products,
      customers,
      locations,
      orders,
      sync,
    };
  }
}
