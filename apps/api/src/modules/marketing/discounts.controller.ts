import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type DiscountBulkInput,
  discountBulkSchema,
  type DiscountBulkResult,
  discountCreateSchema,
  type DiscountLookupItem,
  type DiscountLookupQuery,
  discountLookupQuerySchema,
  type DiscountResponse,
  type DiscountsPage,
  type DiscountsQuery,
  discountsQuerySchema,
  discountUpdateSchema,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { DiscountsService } from './discounts.service.js';

// Un id que no tiene la forma "{tienda}-{c|a}{número}" no existe: 404, no 400.
const idSchema = z.string().max(40);

@ApiTags('discounts')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/discounts')
export class DiscountsController {
  constructor(private readonly discounts: DiscountsService) {}

  @Get()
  @RequirePermission('marketing:read')
  @ApiOperation({ summary: 'Descuentos de las tiendas (?shop, ?status, ?q), leídos de Shopify' })
  list(@CurrentTenant() tenant: TenantContext, @Query({ schema: discountsQuerySchema }) query: DiscountsQuery): Promise<DiscountsPage> {
    return this.discounts.list(tenant, query);
  }

  // Rutas estáticas antes de las dinámicas (:discountId).
  @Get('lookup')
  @RequirePermission('marketing:write')
  @ApiOperation({ summary: 'Buscar productos, colecciones, clientes o segmentos de una tienda para el formulario' })
  lookup(@CurrentTenant() tenant: TenantContext, @Query({ schema: discountLookupQuerySchema }) query: DiscountLookupQuery): Promise<DiscountLookupItem[]> {
    return this.discounts.lookup(tenant, query);
  }

  @Post('bulk')
  @HttpCode(200)
  @RequirePermission('marketing:write')
  @ApiOperation({ summary: 'Activar, desactivar o eliminar descuentos en Shopify' })
  bulk(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Body({ schema: discountBulkSchema }) body: DiscountBulkInput): Promise<DiscountBulkResult> {
    return this.discounts.bulk(tenant, auth.user.id, body);
  }

  @Post()
  @RequirePermission('marketing:write')
  @ApiOperation({ summary: 'Crear un descuento en una tienda de Shopify' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: discountCreateSchema }) body: z.output<typeof discountCreateSchema>,
  ): Promise<DiscountResponse> {
    return this.discounts.create(tenant, auth.user.id, body);
  }

  @Get(':discountId')
  @RequirePermission('marketing:read')
  @ApiOperation({ summary: 'Descuento con todos sus datos, leído de Shopify' })
  get(@CurrentTenant() tenant: TenantContext, @Param('discountId', { schema: idSchema }) id: string): Promise<DiscountResponse> {
    return this.discounts.get(tenant, id);
  }

  @Put(':discountId')
  @RequirePermission('marketing:write')
  @ApiOperation({ summary: 'Guardar un descuento en Shopify' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('discountId', { schema: idSchema }) id: string,
    @Body({ schema: discountUpdateSchema }) body: z.output<typeof discountUpdateSchema>,
  ): Promise<DiscountResponse> {
    return this.discounts.update(tenant, auth.user.id, id, body);
  }
}
