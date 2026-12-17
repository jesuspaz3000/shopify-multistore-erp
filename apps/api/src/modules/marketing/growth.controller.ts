import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type GrowthOverview, type GrowthQuery, growthQuerySchema } from '@erp/contracts';
import type { TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { GrowthService } from './growth.service.js';

@ApiTags('growth')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/growth')
export class GrowthController {
  constructor(private readonly growth: GrowthService) {}

  @Get()
  @RequirePermission('marketing:read')
  @ApiOperation({ summary: 'Rendimiento de marketing (?shop, ?range, ?model): ventas atribuidas, sesiones por tipo de tráfico y por canal (ShopifyQL)' })
  overview(@CurrentTenant() tenant: TenantContext, @Query({ schema: growthQuerySchema }) query: GrowthQuery): Promise<GrowthOverview> {
    return this.growth.overview(tenant, query);
  }
}
