import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  segmentBulkDeleteSchema,
  type Paginated,
  type SegmentCreateInput,
  segmentCreateSchema,
  type SegmentListItem,
  type SegmentPreviewResponse,
  segmentPreviewSchema,
  type SegmentResponse,
  type SegmentsQuery,
  segmentsQuerySchema,
  type SegmentUpdateInput,
  segmentUpdateSchema,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { SegmentsService } from './segments.service.js';

const idSchema = z.coerce.number().int().positive();

@ApiTags('customer-segments')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/customer-segments')
export class SegmentsController {
  constructor(private readonly segments: SegmentsService) {}

  @Get()
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Segmentos de clientes (?q, ?shop, ?sort) con el % de clientes que cumplen cada uno' })
  list(@CurrentTenant() tenant: TenantContext, @Query({ schema: segmentsQuerySchema }) query: SegmentsQuery): Promise<Paginated<SegmentListItem>> {
    return this.segments.list(tenant, query);
  }

  // Rutas estáticas antes de las dinámicas (:segmentId).
  @Post('preview')
  @HttpCode(200)
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Probar una condición sin guardarla: cuántos clientes la cumplen y una página de ellos' })
  preview(@CurrentTenant() tenant: TenantContext, @Body({ schema: segmentPreviewSchema }) body: z.output<typeof segmentPreviewSchema>): Promise<SegmentPreviewResponse> {
    return this.segments.preview(tenant, body);
  }

  @Post('bulk-delete')
  @HttpCode(200)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Eliminar segmentos (también en su tienda)' })
  remove(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: segmentBulkDeleteSchema }) body: z.output<typeof segmentBulkDeleteSchema>,
  ): Promise<{ affected: number }> {
    return this.segments.remove(tenant, auth.user.id, body.ids);
  }

  @Post()
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Crear un segmento (en una tienda se envía a Shopify; sin tienda, solo en el ERP)' })
  create(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Body({ schema: segmentCreateSchema }) body: SegmentCreateInput): Promise<SegmentResponse> {
    return this.segments.create(tenant, auth.user.id, body);
  }

  @Get(':segmentId')
  @RequirePermission('customers:read')
  @ApiOperation({ summary: 'Segmento con su condición, cuántos clientes la cumplen y su envío a Shopify' })
  get(@CurrentTenant() tenant: TenantContext, @Param('segmentId', { schema: idSchema }) id: number): Promise<SegmentResponse> {
    return this.segments.get(tenant, id);
  }

  @Put(':segmentId')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Guardar nombre y condición (se envía a su tienda)' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('segmentId', { schema: idSchema }) id: number,
    @Body({ schema: segmentUpdateSchema }) body: SegmentUpdateInput,
  ): Promise<SegmentResponse> {
    return this.segments.update(tenant, auth.user.id, id, body);
  }

  @Post(':segmentId/duplicate')
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Duplicar un segmento ("Copia de ...")' })
  duplicate(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Param('segmentId', { schema: idSchema }) id: number): Promise<SegmentResponse> {
    return this.segments.duplicate(tenant, auth.user.id, id);
  }

  @Post(':segmentId/shopify-retry')
  @HttpCode(200)
  @RequirePermission('customers:write')
  @ApiOperation({ summary: 'Reintentar el envío a Shopify' })
  retry(@CurrentTenant() tenant: TenantContext, @Param('segmentId', { schema: idSchema }) id: number): Promise<{ queued: number }> {
    return this.segments.retryShopifyPush(tenant, id);
  }
}
