import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  type ExplorationDetail,
  type ExplorationInput,
  explorationInputSchema,
  type ReportAdhocRun,
  reportAdhocRunSchema,
  reportKeySchema,
  type ReportListItem,
  type ReportPinInput,
  reportPinSchema,
  type ReportResult,
  type ReportRunQuery,
  reportRunQuerySchema,
} from '@erp/contracts';
import { CurrentAuth } from '../../shared/http/current-auth.decorator.js';
import type { AuthContext, TenantContext } from '../../shared/http/request-context.js';
import { CurrentTenant, RequirePermission } from '../../shared/tenancy/current-tenant.decorator.js';
import { TenantGuard } from '../identity/index.js';
import { ReportsService } from './reports.service.js';

/** Informes: los predeterminados de Shopify y las exploraciones (ShopifyQL) del equipo. */
@ApiTags('reports')
@ApiCookieAuth()
@UseGuards(TenantGuard)
@Controller('tenants/:tenant/reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Lista de informes (predeterminados y exploraciones) con los fijados y la última consulta del usuario' })
  list(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext): Promise<ReportListItem[]> {
    return this.reports.list(tenant, auth.user.id);
  }

  // Rutas fijas antes de las que llevan :key.
  @Post('run')
  @HttpCode(200)
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Ejecuta una consulta ShopifyQL sin guardarla (Exploración) en una tienda' })
  runAdhoc(@CurrentTenant() tenant: TenantContext, @Body({ schema: reportAdhocRunSchema }) body: ReportAdhocRun): Promise<ReportResult> {
    return this.reports.runAdhoc(tenant, body);
  }

  @Post('explorations')
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Guarda una exploración (aparece en Informes como Personalizado)' })
  create(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Body({ schema: explorationInputSchema }) body: ExplorationInput): Promise<{ key: string }> {
    return this.reports.createExploration(tenant, auth.user.id, body);
  }

  @Get('explorations/:key')
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Una exploración guardada (nombre, consulta y si el usuario puede editarla)' })
  exploration(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Param('key', { schema: reportKeySchema }) key: string): Promise<ExplorationDetail> {
    return this.reports.exploration(tenant, auth.user.id, key);
  }

  @Put('explorations/:key')
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Cambia el nombre o la consulta de una exploración (solo quien la creó)' })
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('key', { schema: reportKeySchema }) key: string,
    @Body({ schema: explorationInputSchema }) body: ExplorationInput,
  ): Promise<{ key: string }> {
    return this.reports.updateExploration(tenant, auth.user.id, key, body);
  }

  @Delete('explorations/:key')
  @HttpCode(204)
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Elimina una exploración (solo quien la creó)' })
  remove(@CurrentTenant() tenant: TenantContext, @CurrentAuth() auth: AuthContext, @Param('key', { schema: reportKeySchema }) key: string): Promise<void> {
    return this.reports.deleteExploration(tenant, auth.user.id, key);
  }

  @Get(':key/run')
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Ejecuta un informe (?shop, ?range, ?compare) y lo marca como consultado' })
  run(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('key', { schema: reportKeySchema }) key: string,
    @Query({ schema: reportRunQuerySchema }) query: ReportRunQuery,
  ): Promise<ReportResult> {
    return this.reports.run(tenant, auth.user.id, key, query);
  }

  @Put(':key/pin')
  @HttpCode(204)
  @RequirePermission('reports:read')
  @ApiOperation({ summary: 'Fija o desfija un informe (para el usuario)' })
  pin(
    @CurrentTenant() tenant: TenantContext,
    @CurrentAuth() auth: AuthContext,
    @Param('key', { schema: reportKeySchema }) key: string,
    @Body({ schema: reportPinSchema }) body: ReportPinInput,
  ): Promise<void> {
    return this.reports.pin(tenant, auth.user.id, key, body.pinned);
  }
}
