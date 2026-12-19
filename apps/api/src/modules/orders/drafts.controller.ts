import { Body, Controller, Delete, Get, Header, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  draftOrderCompleteSchema,
  type DraftOrderDetail,
  draftOrderSaveSchema,
  type DraftOrderSaveResult,
  type DraftOrdersPage,
  type DraftOrdersQuery,
  draftOrdersQuerySchema,
  draftOrderUpdateSchema,
  type OrderCreateResult,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { DraftOrdersService } from './drafts.service.js';

const idSchema = z.string().max(40);

// Va antes que OrdersController en el módulo: con Express, "orders/drafts" no debe caer en "orders/:orderId".
@ApiTags('orders')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/orders/drafts')
export class DraftOrdersController {
  constructor(private readonly drafts: DraftOrdersService) {}

  @Get()
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Borradores de pedido de las tiendas (?shop, ?tab, ?q, ?page), leídos de Shopify' })
  list(@CurrentTenant() tenant: TenantContext, @Query({ schema: draftOrdersQuerySchema }) query: DraftOrdersQuery): Promise<DraftOrdersPage> {
    return this.drafts.list(tenant, query);
  }

  @Get('export')
  @RequirePermission('orders:read')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="borradores.csv"')
  @ApiOperation({ summary: 'Exportar a CSV los borradores de la pestaña y la búsqueda (hasta 2500 por tienda)' })
  export(@CurrentTenant() tenant: TenantContext, @Query({ schema: draftOrdersQuerySchema }) query: DraftOrdersQuery): Promise<string> {
    return this.drafts.exportCsv(tenant, query);
  }

  @Post()
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Guardar un pedido nuevo como borrador en Shopify' })
  create(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Body({ schema: draftOrderSaveSchema }) body: z.output<typeof draftOrderSaveSchema>): Promise<DraftOrderSaveResult> {
    return this.drafts.create(tenant, auth.user.id, body);
  }

  @Get(':draftId')
  @RequirePermission('orders:read')
  @ApiOperation({ summary: 'Borrador con sus productos, cliente, descuento y envío' })
  get(@CurrentTenant() tenant: TenantContext, @Param('draftId', { schema: idSchema }) id: string): Promise<DraftOrderDetail> {
    return this.drafts.get(tenant, id);
  }

  @Put(':draftId')
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Guardar en Shopify los cambios del borrador' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('draftId', { schema: idSchema }) id: string,
    @Body({ schema: draftOrderUpdateSchema }) body: z.output<typeof draftOrderUpdateSchema>,
  ): Promise<DraftOrderDetail> {
    return this.drafts.update(tenant, auth.user.id, id, body);
  }

  @Post(':draftId/complete')
  @HttpCode(200)
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Crear el pedido desde el borrador (pagado o con el pago pendiente)' })
  complete(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('draftId', { schema: idSchema }) id: string,
    @Body({ schema: draftOrderCompleteSchema }) body: z.output<typeof draftOrderCompleteSchema>,
  ): Promise<OrderCreateResult> {
    return this.drafts.complete(tenant, auth.user.id, id, body);
  }

  @Delete(':draftId')
  @HttpCode(204)
  @RequirePermission('orders:write')
  @ApiOperation({ summary: 'Eliminar el borrador en Shopify' })
  remove(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Param('draftId', { schema: idSchema }) id: string): Promise<void> {
    return this.drafts.remove(tenant, auth.user.id, id);
  }
}
