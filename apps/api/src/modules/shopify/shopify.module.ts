import { Module } from '@nestjs/common';
import { TokenCipher } from '../../shared/crypto/token-cipher.js';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CustomersModule } from '../customers/index.js';
import { ShopsModule } from '../shops/index.js';
import { ShopifyCollectionPushRepository } from './collections/shopify-collection-push.repository.js';
import { ShopifyCollectionPushService } from './collections/shopify-collection-push.service.js';
import { ShopifyCustomerImportService } from './customers/shopify-customer-import.service.js';
import { ShopifyCustomerPushRepository } from './customers/shopify-customer-push.repository.js';
import { ShopifyCustomerPushService } from './customers/shopify-customer-push.service.js';
import { ShopifyCompanyPushRepository } from './companies/shopify-company-push.repository.js';
import { ShopifyCompanyPushService } from './companies/shopify-company-push.service.js';
import { ShopifySegmentImportService } from './segments/shopify-segment-import.service.js';
import { ShopifySegmentPushRepository } from './segments/shopify-segment-push.repository.js';
import { ShopifySegmentPushService } from './segments/shopify-segment-push.service.js';
import { ShopifyImportRepository } from './import/shopify-import.repository.js';
import { ShopifyImportService } from './import/shopify-import.service.js';
import { ShopifyAdminClient } from './shopify-admin.client.js';
import { ShopifyConnectionService } from './shopify-connection.service.js';
import { ShopifyController } from './shopify.controller.js';
import { ShopifyPollService } from './poll/shopify-poll.service.js';
import { ShopifyProductPushRepository } from './product-push/shopify-product-push.repository.js';
import { ShopifyProductPushService } from './product-push/shopify-product-push.service.js';
import { ShopifyStockPushRepository } from './stock-push/shopify-stock-push.repository.js';
import { ShopifyStockPushService } from './stock-push/shopify-stock-push.service.js';

/** Integración con Shopify: conexión de tiendas, cliente del Admin API importación (ubicaciones, productos y stock) envío del stock, los productos y las colecciones del ERP a Shopify, y sincronización periódica Shopify -> ERP. */
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule, ShopsModule, CatalogModule, InventoryModule, CustomersModule],
  controllers: [ShopifyController],
  providers: [TokenCipher, ShopifyAdminClient, ShopifyConnectionService, ShopifyImportRepository, ShopifyImportService, ShopifyStockPushRepository, ShopifyStockPushService, ShopifyProductPushRepository, ShopifyProductPushService, ShopifyCollectionPushRepository, ShopifyCollectionPushService, ShopifyCustomerImportService, ShopifyCustomerPushRepository, ShopifyCustomerPushService, ShopifySegmentImportService, ShopifySegmentPushRepository, ShopifySegmentPushService, ShopifyCompanyPushRepository, ShopifyCompanyPushService, ShopifyPollService],
  exports: [ShopifyAdminClient, ShopifyConnectionService],
})
export class ShopifyModule {}
