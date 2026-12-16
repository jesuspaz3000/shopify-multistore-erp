import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  collectionBulkDeleteSchema,
  type CollectionData,
  collectionInputSchema,
  type CollectionListItem,
  type CollectionOption,
  type CollectionPreviewData,
  collectionPreviewSchema,
  type CollectionProduct,
  type CollectionResponse,
  type CollectionsQuery,
  collectionsQuerySchema,
  type Paginated,
  type PaginationQuery,
  paginationQuerySchema,
  type ProductBulkResponse,
  type RetryProductPushResponse,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../../identity/index.js';
import { CollectionsService } from './collections.service.js';

const collectionIdSchema = z.coerce.number().int().positive();

@ApiTags('collections')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/collections')
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @Get()
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'Colecciones, paginadas (?page, ?pageSize, ?q, ?type, ?shop)' })
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query({ schema: collectionsQuerySchema }) query: CollectionsQuery,
  ): Promise<Paginated<CollectionListItem>> {
    return this.collections.list(tenant, query);
  }

  // Rutas estáticas declaradas antes de las dinámicas (:collectionId).
  @Get('options')
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'Todas las colecciones (id, nombre, tipo) para selectores' })
  options(@CurrentTenant() tenant: TenantContext): Promise<CollectionOption[]> {
    return this.collections.options(tenant);
  }

  @Post('preview')
  @HttpCode(200)
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'Productos que entrarían con esas condiciones y elegidos (sin guardar)' })
  preview(
    @CurrentTenant() tenant: TenantContext,
    @Body({ schema: collectionPreviewSchema }) body: CollectionPreviewData,
  ): Promise<Paginated<CollectionProduct>> {
    return this.collections.preview(tenant, body);
  }

  @Post('bulk-delete')
  @HttpCode(200)
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Eliminar varias colecciones (también en sus tiendas Shopify)' })
  bulkDelete(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: collectionBulkDeleteSchema }) body: { ids: number[] },
  ): Promise<ProductBulkResponse> {
    return this.collections.remove(tenant, auth.user.id, body.ids);
  }

  @Post()
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Crear una colección (con condiciones, productos elegidos o ambos)' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: collectionInputSchema }) body: CollectionData,
  ): Promise<CollectionResponse> {
    return this.collections.create(tenant, auth.user.id, body);
  }

  @Get(':collectionId')
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'Colección con sus condiciones, productos elegidos y tiendas' })
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('collectionId', { schema: collectionIdSchema }) id: number,
  ): Promise<CollectionResponse> {
    return this.collections.get(tenant, id);
  }

  @Get(':collectionId/products')
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'Productos de la colección, paginados y en su orden' })
  products(
    @CurrentTenant() tenant: TenantContext,
    @Param('collectionId', { schema: collectionIdSchema }) id: number,
    @Query({ schema: paginationQuerySchema }) query: PaginationQuery,
  ): Promise<Paginated<CollectionProduct>> {
    return this.collections.products(tenant, id, query);
  }

  @Put(':collectionId')
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Guardar la colección completa (se envía a sus tiendas Shopify)' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('collectionId', { schema: collectionIdSchema }) id: number,
    @Body({ schema: collectionInputSchema }) body: CollectionData,
  ): Promise<CollectionResponse> {
    return this.collections.update(tenant, auth.user.id, id, body);
  }

  @Delete(':collectionId')
  @HttpCode(204)
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Eliminar la colección (no sus productos), también en sus tiendas Shopify' })
  async remove(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('collectionId', { schema: collectionIdSchema }) id: number,
  ): Promise<void> {
    await this.collections.get(tenant, id); // 404 si no existe
    await this.collections.remove(tenant, auth.user.id, [id]);
  }

  @Post(':collectionId/shopify-push')
  @HttpCode(200)
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Volver a enviar la colección a sus tiendas Shopify' })
  retryPush(
    @CurrentTenant() tenant: TenantContext,
    @Param('collectionId', { schema: collectionIdSchema }) id: number,
  ): Promise<RetryProductPushResponse> {
    return this.collections.retryShopifyPush(tenant, id);
  }
}
