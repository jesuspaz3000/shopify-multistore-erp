import { Body, Controller, Get, HttpCode, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  SYNC_QUEUE_KINDS,
  type SyncActionResult,
  type SyncOverview,
  type SyncOverviewQuery,
  syncOverviewQuerySchema,
  type SyncQueueKind,
  type SyncRetryAllData,
  syncRetryAllSchema,
} from '@erp/contracts';
import { z } from 'zod';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { SyncService } from './sync.service.js';

const kindSchema = z.enum(SYNC_QUEUE_KINDS);
const idSchema = z.coerce.number().int().positive();

/** Los permisos dependen del tipo de envío (catálogo, inventario o clientes): los revisa el servicio. */
@ApiTags('sync')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/sync')
export class SyncController {
  constructor(private readonly sync: SyncService) {}

  @Get()
  @ApiOperation({ summary: 'Estado de la sincronización: última revisión de cada tienda, colas de envío a Shopify y envíos con error' })
  overview(@CurrentTenant() tenant: TenantContext, @Query({ schema: syncOverviewQuerySchema }) query: SyncOverviewQuery): Promise<SyncOverview> {
    return this.sync.overview(tenant, query);
  }

  @Post('retry')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reintentar todos los envíos que agotaron sus reintentos' })
  retryAll(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Body({ schema: syncRetryAllSchema }) body: SyncRetryAllData,
  ): Promise<SyncActionResult> {
    return this.sync.retryAll(tenant, auth.user.id, body);
  }

  @Post('issues/:kind/:id/retry')
  @HttpCode(200)
  @ApiOperation({ summary: 'Reintentar ya un envío con error' })
  retry(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('kind', { schema: kindSchema }) kind: SyncQueueKind,
    @Param('id', { schema: idSchema }) id: number,
  ): Promise<SyncActionResult> {
    return this.sync.retry(tenant, auth.user.id, kind, id);
  }

  @Post('issues/:kind/:id/discard')
  @HttpCode(200)
  @ApiOperation({ summary: 'Descartar un envío con error (no se envía; un cambio nuevo lo vuelve a enviar)' })
  discard(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('kind', { schema: kindSchema }) kind: SyncQueueKind,
    @Param('id', { schema: idSchema }) id: number,
  ): Promise<SyncActionResult> {
    return this.sync.discard(tenant, auth.user.id, kind, id);
  }
}
