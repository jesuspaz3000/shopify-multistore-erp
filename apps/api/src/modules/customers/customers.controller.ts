import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  customerBulkDeleteSchema,
  type CustomerData,
  customerInputSchema,
  type CustomerListItem,
  type CustomerResponse,
  type CustomersQuery,
  customersQuerySchema,
  type Paginated,
  type ProductBulkResponse,
  type RetryProductPushResponse,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { CustomersService } from './customers.service.js';

const customerIdSchema = z.coerce.number().int().positive();

@ApiTags('customers')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Clientes, paginados (?page, ?pageSize, ?q, ?shop)' })
  list(@CurrentTenant() tenant: TenantContext, @Query({ schema: customersQuerySchema }) query: CustomersQuery): Promise<Paginated<CustomerListItem>> {
    return this.customers.list(tenant, query);
  }

  // Rutas estáticas antes de las dinámicas (:customerId).
  @Post('bulk-delete')
  @HttpCode(200)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Eliminar varios clientes (también en su tienda Shopify); los que tienen pedidos no se eliminan' })
  bulkDelete(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: customerBulkDeleteSchema }) body: { ids: number[] },
  ): Promise<ProductBulkResponse> {
    return this.customers.remove(tenant, auth.user.id, body.ids);
  }

  @Post()
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Crear un cliente (en una tienda Shopify o solo en el ERP)' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: customerInputSchema }) body: CustomerData,
  ): Promise<CustomerResponse> {
    return this.customers.create(tenant, auth.user.id, body);
  }

  @Get(':customerId')
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Cliente con sus direcciones, suscripciones y estado en Shopify' })
  get(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('customerId', { schema: customerIdSchema }) id: number,
  ): Promise<CustomerResponse> {
    return this.customers.get(tenant, id, auth.user.id);
  }

  @Put(':customerId')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Guardar el cliente completo (se envía a su tienda Shopify)' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('customerId', { schema: customerIdSchema }) id: number,
    @Body({ schema: customerInputSchema }) body: CustomerData,
  ): Promise<CustomerResponse> {
    return this.customers.update(tenant, auth.user.id, id, body);
  }

  @Delete(':customerId')
  @HttpCode(204)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Eliminar el cliente (también en su tienda Shopify); uno con pedidos no se elimina' })
  async remove(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('customerId', { schema: customerIdSchema }) id: number,
  ): Promise<void> {
    await this.customers.remove(tenant, auth.user.id, [id]);
  }

  @Post(':customerId/shopify-push')
  @HttpCode(200)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Volver a enviar el cliente a su tienda Shopify' })
  retryPush(@CurrentTenant() tenant: TenantContext, @Param('customerId', { schema: customerIdSchema }) id: number): Promise<RetryProductPushResponse> {
    return this.customers.retryShopifyPush(tenant, id);
  }
}
