import { Body, Controller, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type OrderCalculation,
  orderArchiveSchema,
  orderCalculateSchema,
  orderCancelSchema,
  orderCreateSchema,
  type OrderCreateResult,
  type OrderDetail,
  orderFulfillSchema,
  type OrderLookupQuery,
  orderLookupQuerySchema,
  type OrderLookupResult,
  type OrderMetrics,
  type OrdersPage,
  type OrdersQuery,
  ordersQuerySchema,
  type OrderUpdateInput,
  orderUpdateSchema,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { OrdersService } from './orders.service.js';

// Un id que no tiene la forma "{tienda}-{número}" no existe: 404, no 400.
const idSchema = z.string().max(40);
const shopQuerySchema = z.object({ shop: ordersQuerySchema.shape.shop });

@ApiTags('orders')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Pedidos de las tiendas (?shop, ?tab, ?q, ?page), leídos de Shopify' })
  list(@CurrentTenant() tenant: TenantContext, @Query({ schema: ordersQuerySchema }) query: OrdersQuery): Promise<OrdersPage> {
    return this.orders.list(tenant, query);
  }

  // Rutas estáticas antes de las dinámicas (:orderId).
  @Get('metrics')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Indicadores de hoy: pedidos, artículos, reversiones, preparados, entregados y tiempo hasta la preparación' })
  metrics(@CurrentTenant() tenant: TenantContext, @Query({ schema: shopQuerySchema }) query: z.output<typeof shopQuerySchema>): Promise<OrderMetrics> {
    return this.orders.metrics(tenant, query.shop);
  }

  @Get('export')
  @RequirePermission('orders:read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="pedidos.csv"')
  @ApiOperation({ summary: 'Exportar a CSV los pedidos de la pestaña y la búsqueda (hasta 2500 por tienda)' })
  export(@CurrentTenant() tenant: TenantContext, @Query({ schema: ordersQuerySchema }) query: OrdersQuery): Promise<string> {
    return this.orders.exportCsv(tenant, query);
  }

  @Get('lookup')
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Buscar productos o clientes de una tienda para crear un pedido' })
  lookup(@CurrentTenant() tenant: TenantContext, @Query({ schema: orderLookupQuerySchema }) query: OrderLookupQuery): Promise<OrderLookupResult> {
    return this.orders.lookup(tenant, query);
  }

  @Post('calculate')
  @HttpCode(200)
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Calcular en Shopify los totales de un pedido nuevo (no guarda nada)' })
  calculate(@CurrentTenant() tenant: TenantContext, @Body({ schema: orderCalculateSchema }) body: z.output<typeof orderCalculateSchema>): Promise<OrderCalculation> {
    return this.orders.calculate(tenant, body);
  }

  @Post()
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Crear un pedido en Shopify (pagado o con el pago pendiente)' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: orderCreateSchema }) body: z.output<typeof orderCreateSchema>,
  ): Promise<OrderCreateResult> {
    return this.orders.create(tenant, auth.user.id, body);
  }

  @Get(':orderId')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Pedido con todos sus datos, leído de Shopify' })
  get(@CurrentTenant() tenant: TenantContext, @Param('orderId', { schema: idSchema }) id: string): Promise<OrderDetail> {
    return this.orders.get(tenant, id);
  }

  @Put(':orderId')
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Guardar en Shopify la nota, las etiquetas o el correo del pedido' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('orderId', { schema: idSchema }) id: string,
    @Body({ schema: orderUpdateSchema }) body: OrderUpdateInput,
  ): Promise<OrderDetail> {
    return this.orders.update(tenant, auth.user.id, id, body);
  }

  @Post(':orderId/mark-paid')
  @HttpCode(200)
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Marcar el pedido como pagado (pago manual)' })
  markAsPaid(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Param('orderId', { schema: idSchema }) id: string): Promise<OrderDetail> {
    return this.orders.markAsPaid(tenant, auth.user.id, id);
  }

  @Post(':orderId/fulfill')
  @HttpCode(200)
  @RequirePermission('fulfillment:write')
  @ApiOperation({ summary: 'Marcar como preparado lo pendiente de una ubicación (con seguimiento opcional)' })
  fulfill(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('orderId', { schema: idSchema }) id: string,
    @Body({ schema: orderFulfillSchema }) body: z.output<typeof orderFulfillSchema>,
  ): Promise<OrderDetail> {
    return this.orders.fulfill(tenant, auth.user.id, id, body);
  }

  @Post(':orderId/archive')
  @HttpCode(200)
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Archivar o desarchivar el pedido' })
  archive(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('orderId', { schema: idSchema }) id: string,
    @Body({ schema: orderArchiveSchema }) body: z.output<typeof orderArchiveSchema>,
  ): Promise<OrderDetail> {
    return this.orders.archive(tenant, auth.user.id, id, body.archived);
  }

  @Post(':orderId/cancel')
  @HttpCode(200)
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Cancelar el pedido (reembolso y reabastecimiento opcionales)' })
  cancel(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('orderId', { schema: idSchema }) id: string,
    @Body({ schema: orderCancelSchema }) body: z.output<typeof orderCancelSchema>,
  ): Promise<OrderDetail> {
    return this.orders.cancel(tenant, auth.user.id, id, body);
  }
}
