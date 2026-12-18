import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ShopifyModule } from '../shopify/index.js';
import { AnalyticsService } from './analytics.service.js';
import { ReportingController } from './reporting.controller.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

/** Informes y estadísticas: panel de control, vista en tiempo real e informes, leídos de Shopify con ShopifyQL. */
@Module({
  imports: [DatabaseModule, IdentityModule, ShopifyModule, AuditModule],
  controllers: [ReportingController, ReportsController],
  providers: [AnalyticsService, ReportsService],
})
export class ReportingModule {}
