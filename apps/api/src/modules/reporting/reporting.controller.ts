import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type AnalyticsDashboard, type AnalyticsQuery, analyticsQuerySchema } from '@erp/contracts';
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

  @Get()
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Panel de control de Informes y estadísticas (?shop, ?range): ventas, pedidos, sesiones y conversión leídos de Shopify (ShopifyQL)' })
  dashboard(@CurrentTenant() tenant: TenantContext, @Query({ schema: analyticsQuerySchema }) query: AnalyticsQuery): Promise<AnalyticsDashboard> {
    return this.analytics.dashboard(tenant, query);
  }
}
