import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ShopifyModule } from '../shopify/index.js';
import { DiscountsController } from './discounts.controller.js';
import { DiscountsService } from './discounts.service.js';
import { GrowthController } from './growth.controller.js';
import { GrowthService } from './growth.service.js';

/** Crecimiento (marketing): atribución leída de Shopify con ShopifyQL. Descuentos: leídos y guardados directamente en Shopify. */
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule, ShopifyModule],
  controllers: [GrowthController, DiscountsController],
  providers: [GrowthService, DiscountsService],
})
export class MarketingModule {}
