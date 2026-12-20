import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ShopifyModule } from '../shopify/index.js';
import { DraftOrdersController } from './drafts.controller.js';
import { DraftOrdersService } from './drafts.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

/** Pedidos y borradores: leídos y guardados directamente en Shopify (lista, detalle, preparación, pago y creación). */
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule, ShopifyModule],
  // Borradores primero: sus rutas estáticas (orders/drafts) van antes que orders/:orderId.
  controllers: [DraftOrdersController, OrdersController],
  providers: [OrdersService, DraftOrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
