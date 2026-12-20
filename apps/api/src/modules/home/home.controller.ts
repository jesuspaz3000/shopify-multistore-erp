import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type HomeOverview, type HomeQuery, homeQuerySchema } from '@erp/contracts';
import type { TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { HomeService } from './home.service.js';

/** Cada parte depende de su permiso (catálogo, clientes, inventario, pedidos): las que el rol no ve vuelven en null. */
@ApiTags('home')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/home')
export class HomeController {
  constructor(private readonly home: HomeService) {}

  @Get()
  @ApiOperation({ summary: 'Página de inicio (?shop): pendientes (pedidos, envíos con error, agotados, permisos) y números del negocio' })
  overview(@CurrentTenant() tenant: TenantContext, @Query({ schema: homeQuerySchema }) query: HomeQuery): Promise<HomeOverview> {
    return this.home.overview(tenant, query);
  }
}
