import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../shared/database/database.module.js';
import { StorageModule } from '../../shared/storage/storage.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { CollectionsController } from './collections/collections.controller.js';
import { CollectionsRepository } from './collections/collections.repository.js';
import { CollectionsService } from './collections/collections.service.js';
import { MediaController } from './media/media.controller.js';
import { MediaRepository } from './media/media.repository.js';
import { MediaService } from './media/media.service.js';
import { ProductExportRepository } from './products/export/product-export.repository.js';
import { ProductExportService } from './products/export/product-export.service.js';
import { ProductsController } from './products/products.controller.js';
import { ProductsRepository } from './products/products.repository.js';
import { ProductsService } from './products/products.service.js';
import { TenantCurrencyReader } from './products/tenant-currency.reader.js';
import { ShopAccess } from './shop-access.js';
import { TaxonomyController } from './taxonomy/taxonomy.controller.js';
import { TaxonomyRepository } from './taxonomy/taxonomy.repository.js';
import { TaxonomyService } from './taxonomy/taxonomy.service.js';

// Catálogo maestro: productos, opciones, variantes (cada una con su ítem de inventario) e imágenes.
// Categorías: taxonomía estándar de Shopify. Colecciones: productos elegidos a mano y/o condiciones (se evalúan en el ERP). Pendiente: bundles, publicación por tienda.
@Module({
  imports: [DatabaseModule, AuditModule, IdentityModule, InventoryModule, StorageModule],
  controllers: [ProductsController, CollectionsController, MediaController, TaxonomyController],
  providers: [ShopAccess, ProductsRepository, ProductsService, ProductExportRepository, ProductExportService, TenantCurrencyReader, MediaRepository, MediaService, TaxonomyRepository, TaxonomyService, CollectionsRepository, CollectionsService],
  exports: [CollectionsService, ProductsService, MediaService, TaxonomyService, TaxonomyRepository],
})
export class CatalogModule {}
