import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { OrdersModule } from '../orders/index.js';
import { SyncModule } from '../sync/index.js';
import { HomeController } from './home.controller.js';
import { HomeRepository } from './home.repository.js';
import { HomeService } from './home.service.js';

/** Página de inicio (Resumen). Los indicadores de ventas los da el módulo de informes (analytics/summary). */
@Module({
  imports: [DatabaseModule, IdentityModule, OrdersModule, SyncModule],
  controllers: [HomeController],
  providers: [HomeRepository, HomeService],
})
export class HomeModule {}
