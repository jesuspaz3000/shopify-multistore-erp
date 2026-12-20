import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { envSchema } from './config/env.schema.js';
import { AuditModule } from './modules/audit/index.js';
import { CatalogModule } from './modules/catalog/index.js';
import { CustomersModule } from './modules/customers/index.js';
import { HomeModule } from './modules/home/index.js';
import { IdentityModule } from './modules/identity/index.js';
import { InventoryModule } from './modules/inventory/index.js';
import { MarketingModule } from './modules/marketing/index.js';
import { OrdersModule } from './modules/orders/index.js';
import { ReportingModule } from './modules/reporting/index.js';
import { ShopifyModule } from './modules/shopify/index.js';
import { ShopsModule } from './modules/shops/index.js';
import { SyncModule } from './modules/sync/index.js';
import { HealthModule } from './shared/health/health.module.js';
import { RateLimitModule } from './shared/http/rate-limit.js';

@Module({
  imports: [
    // Valida las variables de entorno al arrancar (Zod). El .env de la raíz lo carga
    // `nest start --env-file`; envFilePath es el respaldo (tests, drizzle, etc.).
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '../../.env',
      validationSchema: envSchema,
    }),
    RateLimitModule,
    HealthModule,
    AuditModule,
    IdentityModule,
    ShopsModule,
    ShopifyModule,
    InventoryModule,
    CatalogModule,
    CustomersModule,
    MarketingModule,
    OrdersModule,
    ReportingModule,
    SyncModule,
    HomeModule,
  ],
})
export class AppModule {}
