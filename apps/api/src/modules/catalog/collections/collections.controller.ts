import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { type CollectionCreateInput, collectionCreateSchema, type CollectionOption } from '@erp/contracts';
import { CurrentAuth } from '../../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../../identity/index.js';
import { CollectionsService } from './collections.service.js';

@ApiTags('collections')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/collections')
export class CollectionsController {
  constructor(private readonly collections: CollectionsService) {}

  @Get()
  @RequirePermission('catalog:read')
  @ApiOperation({ summary: 'Colecciones de la empresa (manuales y automáticas), por nombre' })
  list(@CurrentTenant() tenant: TenantContext): Promise<CollectionOption[]> {
    return this.collections.list(tenant);
  }

  @Post()
  @RequirePermission('catalog:write')
  @ApiOperation({ summary: 'Crear una colección manual' })
  create(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: collectionCreateSchema }) body: Required<CollectionCreateInput>,
  ): Promise<CollectionOption> {
    return this.collections.create(tenant, auth.user.id, body.title);
  }
}
