// API pública del catálogo maestro: lo único que otros módulos pueden importar.
export { CatalogModule } from './catalog.module.js';
export { ProductsService } from './products/products.service.js';
export { productOutOfStock } from './products/products.repository.js';
