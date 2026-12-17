import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type CompaniesQuery,
  companiesQuerySchema,
  companyBulkDeleteSchema,
  type CompanyCreateData,
  companyCreateSchema,
  type CompanyListItem,
  type CompanyLocationSaveData,
  companyLocationSaveSchema,
  type CompanyResponse,
  type CompanyUpdateData,
  companyUpdateSchema,
  type Paginated,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { CompaniesService } from './companies.service.js';

const idSchema = z.coerce.number().int().positive();
const versionQuery = z.object({ version: z.coerce.number().int().positive() });

@ApiTags('companies')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get()
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Empresas (Shopify B2B) con sus sucursales, contacto principal, pedidos e ingresos (?q, ?shop, ?sort)' })
  list(@CurrentTenant() tenant: TenantContext, @Query({ schema: companiesQuerySchema }) query: CompaniesQuery): Promise<Paginated<CompanyListItem>> {
    return this.companies.list(tenant, query);
  }

  // Rutas estáticas antes de las dinámicas (:companyId).
  @Post('bulk-delete')
  @HttpCode(200)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Eliminar empresas (también en su tienda; los clientes no se eliminan)' })
  remove(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: companyBulkDeleteSchema }) body: z.output<typeof companyBulkDeleteSchema>,
  ): Promise<{ affected: number }> {
    return this.companies.remove(tenant, auth.user.id, body.ids);
  }

  @Post()
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Crear una empresa con su primera sucursal (en una tienda se envía a Shopify; sin tienda, solo en el ERP)' })
  create(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Body({ schema: companyCreateSchema }) body: CompanyCreateData): Promise<CompanyResponse> {
    return this.companies.create(tenant, auth.user.id, body);
  }

  @Get(':companyId')
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Empresa con sus sucursales, clientes y su envío a Shopify' })
  get(@CurrentTenant() tenant: TenantContext, @Param('companyId', { schema: idSchema }) id: number): Promise<CompanyResponse> {
    return this.companies.get(tenant, id);
  }

  @Put(':companyId')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Guardar nombre, identificación, nota, clientes y contacto principal' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', { schema: idSchema }) id: number,
    @Body({ schema: companyUpdateSchema }) body: CompanyUpdateData,
  ): Promise<CompanyResponse> {
    return this.companies.update(tenant, auth.user.id, id, body);
  }

  @Post(':companyId/locations')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Agregar una sucursal' })
  createLocation(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', { schema: idSchema }) id: number,
    @Body({ schema: companyLocationSaveSchema }) body: CompanyLocationSaveData,
  ): Promise<CompanyResponse> {
    return this.companies.createLocation(tenant, auth.user.id, id, body);
  }

  @Put(':companyId/locations/:locationId')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Guardar una sucursal (dirección, pago, impuestos y sus clientes)' })
  updateLocation(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', { schema: idSchema }) id: number,
    @Param('locationId', { schema: idSchema }) locationId: number,
    @Body({ schema: companyLocationSaveSchema }) body: CompanyLocationSaveData,
  ): Promise<CompanyResponse> {
    return this.companies.updateLocation(tenant, auth.user.id, id, locationId, body);
  }

  @Delete(':companyId/locations/:locationId')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Eliminar una sucursal (?version; la empresa necesita al menos una)' })
  removeLocation(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('companyId', { schema: idSchema }) id: number,
    @Param('locationId', { schema: idSchema }) locationId: number,
    @Query({ schema: versionQuery }) query: z.output<typeof versionQuery>,
  ): Promise<CompanyResponse> {
    return this.companies.removeLocation(tenant, auth.user.id, id, locationId, query.version);
  }

  @Post(':companyId/shopify-retry')
  @HttpCode(200)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Reintentar el envío a Shopify' })
  retry(@CurrentTenant() tenant: TenantContext, @Param('companyId', { schema: idSchema }) id: number): Promise<{ queued: number }> {
    return this.companies.retryShopifyPush(tenant, id);
  }
}
