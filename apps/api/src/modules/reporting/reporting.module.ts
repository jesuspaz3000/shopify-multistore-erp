import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ShopifyModule } from '../shopify/index.js';
import { AnalyticsService } from './analytics.service.js';
import { ReportingController } from './reporting.controller.js';

/** Informes y estadísticas: panel de control leído de Shopify con ShopifyQL. */
@Module({
  imports: [DatabaseModule, IdentityModule, ShopifyModule],
  controllers: [ReportingController],
  providers: [AnalyticsService],
})
export class ReportingModule {}
