import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type AnalyticsDashboard, type AnalyticsQuery, analyticsQuerySchema, type AnalyticsSummary, type LiveQuery, liveQuerySchema, type LiveView } from '@erp/contracts';
import type { TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { AnalyticsService } from './analytics.service.js';

@ApiTags('analytics')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/analytics')
export class ReportingController {
  constructor(private readonly analytics: AnalyticsService) {}

  // Ruta fija antes de la raíz por claridad (el adaptador Express compara en orden).
  @Get('live')
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Vista en tiempo real (?shop): visitantes de los últimos minutos, comportamiento, ventas y sesiones de hoy, y lugares para el globo' })
  live(@CurrentTenant() tenant: TenantContext, @Query({ schema: liveQuerySchema }) query: LiveQuery): Promise<LiveView> {
    return this.analytics.live(tenant, query);
  }

  @Get('summary')
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Resumen para la página de inicio (?shop, ?range): ventas, pedidos, sesiones, conversión y productos más vendidos' })
  summary(@CurrentTenant() tenant: TenantContext, @Query({ schema: analyticsQuerySchema }) query: AnalyticsQuery): Promise<AnalyticsSummary> {
    return this.analytics.summary(tenant, query);
  }

  @Get()
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Panel de control de Informes y estadísticas (?shop, ?range): ventas, pedidos, sesiones y conversión leídos de Shopify (ShopifyQL)' })
  dashboard(@CurrentTenant() tenant: TenantContext, @Query({ schema: analyticsQuerySchema }) query: AnalyticsQuery): Promise<AnalyticsDashboard> {
    return this.analytics.dashboard(tenant, query);
  }
}
