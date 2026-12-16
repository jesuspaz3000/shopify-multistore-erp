import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { InventoryPolicy, ProductExportData, ProductStatus, WeightUnit } from '@erp/contracts';
import type { Env } from '../../../../config/env.schema.js';
import type { TenantContext } from '../../../../shared/http/request-context.js';
import { mediaUrl } from '../../media/media.service.js';
import { TaxonomyService } from '../../taxonomy/taxonomy.service.js';
import { ProductsRepository } from '../products.repository.js';
import { trimDecimal } from '../trim-decimal.js';
import { ShopAccess } from '../../shop-access.js';
import { csvHeader, csvProducts, type ExportProduct } from './product-csv.js';
import { ProductExportRepository } from './product-export.repository.js';

/** Productos por lote: pocas consultas por lote y el archivo sale mientras se arma (no todo en memoria). */
const BATCH = 200;

export type ProductExport = {
  filename: string;
  productCount: number;
  body: ReadableStream<Uint8Array>;
};

/** Exportación del catálogo a CSV con el formato de Shopify. */
@Injectable()
export class ProductExportService {
  constructor(
    private readonly shopAccess: ShopAccess,
    private readonly productsRepo: ProductsRepository,
    private readonly repo: ProductExportRepository,
    private readonly taxonomy: TaxonomyService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  /**
   * Valida y resuelve qué productos van ANTES de empezar a enviar (así un error es un 4xx normal, no un
   * archivo cortado); luego el CSV se arma lote a lote.
   */
  async export(tenant: TenantContext, input: ProductExportData): Promise<ProductExport> {
    let ids: number[];
    if (input.ids) {
      // Los elegidos, en el orden en que se ven; los de otra empresa o eliminados se ignoran.
      const existing = new Set(await this.productsRepo.existingIds(tenant.tenantId, input.ids));
      ids = input.ids.filter((id) => existing.has(id));
    } else {
      const shopId = await this.shopAccess.resolve(tenant, input.shop);
      ids = await this.productsRepo.filteredIds(tenant.tenantId, input, shopId);
    }

    const encoder = new TextEncoder();
    const batch = (part: number[]) => this.batch(tenant, part);
    async function* chunks() {
      yield encoder.encode(csvHeader(input.format));
      for (let i = 0; i < ids.length; i += BATCH) {
        yield encoder.encode(csvProducts(await batch(ids.slice(i, i + BATCH))));
      }
    }
    const date = new Date().toISOString().slice(0, 10);
    return {
      filename: `productos_${tenant.slug}_${date}.csv`,
      productCount: ids.length,
      body: toStream(chunks()),
    };
  }

  /** Un lote de productos, en el orden de `ids`, listo para el CSV. */
  private async batch(tenant: TenantContext, ids: number[]): Promise<ExportProduct[]> {
    const { rows, options, values, variants, links, images } = await this.repo.load(tenant.tenantId, ids);
    const categories = await this.taxonomy.byIds(rows.map((r) => r.categoryGid).filter((g): g is string => !!g));
    const valueById = new Map(values.map((v) => [v.id, v]));
    // Las imágenes subidas solo al ERP no tienen URL de Shopify: va la del ERP (requiere iniciar sesión).
    const erpBase = `${this.config.get('WEB_ORIGIN', { infer: true })}/api`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const optionsOf = groupBy(options, (o) => o.productId);
    const variantsOf = groupBy(variants, (v) => v.variant.productId);
    const linksOf = groupBy(links, (l) => l.variantId);
    const imagesOf = groupBy(images, (m) => m.productId);

    return ids.flatMap((id): ExportProduct[] => {
      const product = byId.get(id);
      if (!product) return [];
      const productOptions = optionsOf.get(id) ?? [];
      return [
        {
          title: product.title,
          handle: product.handle,
          descriptionHtml: product.descriptionHtml,
          vendor: product.vendor,
          productType: product.productType,
          category: (product.categoryGid && categories.get(product.categoryGid)?.fullName) || null,
          tags: product.tags,
          status: product.status as ProductStatus,
          seoTitle: product.seoTitle,
          seoDescription: product.seoDescription,
          options: productOptions.map((o) => o.name),
          variants: (variantsOf.get(id) ?? []).map(({ variant, item }) => {
            const chosen = (linksOf.get(variant.id) ?? []).map((l) => valueById.get(l.optionValueId));
            return {
              optionValues: productOptions.map((o) => chosen.find((v) => v?.optionId === o.id)?.name ?? ''),
              sku: variant.sku,
              barcode: variant.barcode,
              price: variant.basePrice ? trimDecimal(variant.basePrice) : null,
              compareAtPrice: variant.compareAtPrice ? trimDecimal(variant.compareAtPrice) : null,
              cost: item.unitCost ? trimDecimal(item.unitCost) : null,
              taxable: variant.taxable,
              tracked: item.tracked,
              inventoryPolicy: variant.inventoryPolicy as InventoryPolicy,
              requiresShipping: item.requiresShipping,
              weight: item.weightValue,
              weightUnit: (item.weightUnit ?? 'KILOGRAMS') as WeightUnit,
            };
          }),
          images: (imagesOf.get(id) ?? []).map((m) => ({
            url: m.remoteUrl ?? `${erpBase}${mediaUrl(tenant.slug, m.mediaId)}`,
            alt: m.alt,
          })),
        },
      ];
    });
  }
}

/** Agrupa conservando el orden (las consultas ya vienen ordenadas por posición). */
function groupBy<T, K>(items: T[], key: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = groups.get(k);
    if (list) list.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

/** Stream web a partir de un generador: cada lote se arma cuando el cliente pide más (respeta la contrapresión). */
function toStream(source: AsyncGenerator<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await source.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() {
      await source.return(undefined);
    },
  });
}
