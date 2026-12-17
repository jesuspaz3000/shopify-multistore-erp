import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ShopifyModule } from '../shopify/index.js';
import { GrowthController } from './growth.controller.js';
import { GrowthService } from './growth.service.js';

/** Crecimiento (marketing): atribución leída de Shopify con ShopifyQL. Colecciones y descuentos vendrán aquí. */
@Module({
  imports: [DatabaseModule, IdentityModule, ShopifyModule],
  controllers: [GrowthController],
  providers: [GrowthService],
})
export class MarketingModule {}
