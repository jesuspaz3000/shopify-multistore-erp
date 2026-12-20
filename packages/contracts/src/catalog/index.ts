import { z } from 'zod';
import { paginationQuerySchema } from '../common/index.js';
import type { ShopifyPushStatus } from '../inventory/index.js';

// ---------- Catálogos ----------

/** Ciclo de vida del producto en el ERP (el estado en cada tienda llegará con la publicación). */
export const PRODUCT_STATUSES = ['ACTIVE', 'DRAFT', 'ARCHIVED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const WEIGHT_UNITS = ['GRAMS', 'KILOGRAMS', 'OUNCES', 'POUNDS'] as const;
export type WeightUnit = (typeof WEIGHT_UNITS)[number];

/** Límites de Shopify: 3 opciones por producto y 2048 variantes. */
export const MAX_PRODUCT_OPTIONS = 3;
export const MAX_PRODUCT_VARIANTS = 2048;

/** Título de la variante única de un producto sin opciones (como en Shopify). */
export const DEFAULT_VARIANT_TITLE = 'Default Title';

// ---------- Multimedia ----------

/** Imágenes aceptadas (el tipo real se verifica por los bytes en el servidor) y tamaño máximo (como Shopify: 20 MB). */
export const MEDIA_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
export const MEDIA_MAX_BYTES = 20 * 1024 * 1024;
export const MAX_PRODUCT_MEDIA = 250;

/** Imagen subida. `url` es relativa a la API (en el navegador: /api + url). */
export type MediaResponse = {
  id: number;
  url: string;
  alt: string | null;
  mimeType: string;
  width: number | null;
  height: number | null;
  fileSize: number;
  /** Nombre visible del archivo (editable). */
  filename: string;
  createdAt: string;
};

/** Detalle de una imagen: dónde se usa (como "Usado en" de Shopify). */
export type MediaDetailResponse = MediaResponse & { usage: { products: number } };

/** Nombre de archivo: sin rutas ni caracteres de control. */
export const mediaFilenameSchema = z
  .string('Escribe un nombre')
  .trim()
  .min(1, 'Escribe un nombre')
  .max(255, 'Máximo 255 caracteres')
  .refine((name) => !/[\\/\u0000-\u001f\u007f]/.test(name), 'No puede tener / \\ ni caracteres de control');

export const updateMediaSchema = z.object({ filename: mediaFilenameSchema });
export type UpdateMediaData = z.output<typeof updateMediaSchema>;

/** Imagen del producto (en orden; la primera es la principal) con su texto alternativo. */
export const productMediaInputSchema = z.object({
  id: z.number().int().positive(),
  alt: z
    .union([z.literal(''), z.string().trim().max(512, 'Máximo 512 caracteres')])
    .nullish()
    .transform((value) => (value ? value : null)),
});

// ---------- Categoría (taxonomía estándar de Shopify) ----------

/** Categoría de la taxonomía de Shopify. `id` es el GID (gid://shopify/TaxonomyCategory/sg-4-17-2-17). */
export type TaxonomyCategoryResponse = { id: string; name: string; fullName: string; isLeaf: boolean; level: number };

/** Buscar (q) o navegar (hijos de parentId; sin ninguno = categorías raíz). */
export const taxonomyQuerySchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  parentId: z.string().trim().max(150).optional().catch(undefined),
});
export type TaxonomyQuery = z.output<typeof taxonomyQuerySchema>;

/** Categoría elegida: el GID o el código corto ("sg-4-17-2-17"). */
const categoryIdSchema = z
  .union([z.literal(''), z.string().trim().max(150).regex(/^(gid:\/\/shopify\/TaxonomyCategory\/)?[a-z]{2}(-\d+)*$/, 'Categoría inválida')])
  .nullish()
  .transform((value) => (value ? value : null));

// ---------- Query ----------

export const productsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(PRODUCT_STATUSES).optional().catch(undefined),
  /** "out" = agotados: controlan stock y no les queda disponible en ninguna bodega. */
  stock: z.enum(['out']).optional().catch(undefined),
  /** Handle de una tienda: solo sus productos. Sin él ("Todas las tiendas"): el catálogo completo. */
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
});
export type ProductsQuery = z.output<typeof productsQuerySchema>;

// ---------- Campos ----------

/** Texto opcional: '' o ausente = null. */
const nullableText = (max: number) =>
  z
    .union([z.literal(''), z.string().trim().max(max, `Máximo ${max} caracteres`)])
    .nullish()
    .transform((value) => (value ? value : null));

/** Monto decimal como texto (sin errores de redondeo): "19.90". '' = sin monto. */
const decimal = (integerDigits: number, message: string) =>
  z
    .union([
      z.literal(''),
      z
        .string()
        .trim()
        .regex(new RegExp(`^\\d{1,${integerDigits}}(\\.\\d{1,4})?$`), message),
    ])
    .nullish()
    .transform((value) => (value ? value : null));

export const moneySchema = decimal(14, 'Monto inválido (ej. 19.90)');

/** Precio obligatorio (como en Shopify: puede ser 0, no puede quedar vacío). */
const requiredPriceSchema = z
  .string('El precio no puede quedar vacío')
  .trim()
  .min(1, 'El precio no puede quedar vacío')
  .regex(/^\d{1,14}(\.\d{1,4})?$/, 'Monto inválido (ej. 19.90)');

/** Qué hacer al agotarse: DENY = dejar de vender · CONTINUE = seguir vendiendo (Shopify inventoryPolicy). */
export const INVENTORY_POLICIES = ['DENY', 'CONTINUE'] as const;
export type InventoryPolicy = (typeof INVENTORY_POLICIES)[number];

/** URL del producto: minúsculas, números y guiones (ej. polera-basica). */
export const productHandleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Solo minúsculas, números y guiones (ej. polera-basica)');
const weightSchema = decimal(8, 'Peso inválido (ej. 0.5)');

const uniqueTexts = (label: string) => (list: string[]) =>
  new Set(list.map((v) => v.toLowerCase())).size === list.length || `${label} repetido`;

// ---------- Requests ----------

export const productOptionInputSchema = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre de la opción').max(255),
  values: z
    .array(z.string().trim().min(1).max(255))
    .min(1, 'Agrega al menos un valor')
    .max(100, 'Máximo 100 valores')
    .refine((list) => uniqueTexts('Valor')(list) === true, 'Hay un valor repetido'),
});

export const variantInputSchema = z.object({
  /** Variante existente (al editar). Sin id = variante nueva. */
  id: z.number().int().positive().optional(),
  /** Un valor por opción, en el orden de las opciones. */
  optionValues: z.array(z.string().trim().min(1).max(255)).max(MAX_PRODUCT_OPTIONS),
  sku: nullableText(255),
  barcode: nullableText(255),
  price: requiredPriceSchema,
  /** Precio "antes" (tachado). Debe ser mayor que el precio. */
  compareAtPrice: moneySchema,
  cost: moneySchema,
  tracked: z.boolean().default(true),
  inventoryPolicy: z.enum(INVENTORY_POLICIES).default('DENY'),
  requiresShipping: z.boolean().default(true),
  taxable: z.boolean().default(true),
  weight: weightSchema,
  weightUnit: z.enum(WEIGHT_UNITS).default('KILOGRAMS'),
  /** Aduana: país de origen (ISO 3166-1 alfa-2) y código SA (Sistema Armonizado, 6 a 13 dígitos). */
  countryCodeOfOrigin: z
    .union([z.literal(''), z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'País inválido')])
    .nullish()
    .transform((value) => (value ? value : null)),
  harmonizedSystemCode: z
    .union([z.literal(''), z.string().trim().regex(/^\d{6,13}$/, 'Entre 6 y 13 dígitos (ej. 610910)')])
    .nullish()
    .transform((value) => (value ? value : null)),
  /**
   * Stock inicial por bodega (solo variantes NUEVAS; el de las existentes se ajusta en Inventario
   * para que quede en el kardex con su motivo).
   */
  quantities: z
    .array(z.object({ locationId: z.number().int().positive(), quantity: z.number().int().min(0, 'No puede ser negativa').max(1_000_000_000) }))
    .max(100)
    .default([])
    .refine((list) => new Set(list.map((q) => q.locationId)).size === list.length, 'Una bodega aparece dos veces'),
});
export type VariantInput = z.input<typeof variantInputSchema>;

export const productInputSchema = z
  .object({
    title: z.string().trim().min(1, 'Escribe el título').max(255),
    description: nullableText(50_000),
    vendor: nullableText(255),
    productType: nullableText(255),
    /** Categoría de la taxonomía de Shopify (null = sin categoría). */
    categoryId: categoryIdSchema,
    status: z.enum(PRODUCT_STATUSES, 'Estado inválido').default('ACTIVE'),
    tags: z
      .array(z.string().trim().min(1).max(255))
      .max(250)
      .default([])
      .transform((list) => [...new Map(list.map((t) => [t.toLowerCase(), t])).values()]),
    /** Colecciones MANUALES del producto. Sin enviar = no se tocan (las automáticas las decide Shopify). */
    collectionIds: z
      .array(z.number().int().positive())
      .max(250, 'Máximo 250 colecciones')
      .optional()
      .transform((ids) => (ids ? [...new Set(ids)] : undefined)),
    options: z
      .array(productOptionInputSchema)
      .max(MAX_PRODUCT_OPTIONS, `Máximo ${MAX_PRODUCT_OPTIONS} opciones`)
      .default([])
      .refine((list) => uniqueTexts('Opción')(list.map((o) => o.name)) === true, 'Hay dos opciones con el mismo nombre'),
    media: z
      .array(productMediaInputSchema)
      .max(MAX_PRODUCT_MEDIA, `Máximo ${MAX_PRODUCT_MEDIA} imágenes`)
      .default([])
      .refine((list) => new Set(list.map((m) => m.id)).size === list.length, 'Una imagen aparece dos veces'),
    variants: z
      .array(variantInputSchema)
      .min(1, 'El producto necesita al menos una variante')
      .max(MAX_PRODUCT_VARIANTS, `Máximo ${MAX_PRODUCT_VARIANTS} variantes`),
    /** Ficha en buscadores (Shopify: título hasta 70 caracteres, descripción hasta 160). */
    seoTitle: nullableText(70),
    seoDescription: nullableText(160),
    /** URL del producto. Vacío al crear = se genera desde el título. */
    handle: z
      .union([z.literal(''), productHandleSchema])
      .nullish()
      .transform((value) => (value ? value : null)),
    /** Versión que se editó (al guardar cambios): si otro la cambió antes, se rechaza. */
    version: z.number().int().positive().optional(),
  })
  .superRefine((product, ctx) => {
    const { options, variants } = product;
    if (options.length === 0 && variants.length > 1) {
      ctx.addIssue({ code: 'custom', path: ['variants'], message: 'Sin opciones el producto tiene una sola variante' });
    }
    const combos = new Set<string>();
    const skus = new Set<string>();
    variants.forEach((variant, index) => {
      if (variant.optionValues.length !== options.length) {
        ctx.addIssue({ code: 'custom', path: ['variants', index, 'optionValues'], message: 'Faltan valores de opción' });
        return;
      }
      variant.optionValues.forEach((value, i) => {
        if (!options[i].values.some((v) => v.toLowerCase() === value.toLowerCase())) {
          ctx.addIssue({
            code: 'custom',
            path: ['variants', index, 'optionValues'],
            message: `"${value}" no es un valor de ${options[i].name}`,
          });
        }
      });
      const combo = variant.optionValues.map((v) => v.toLowerCase()).join('\u0000');
      if (combos.has(combo)) {
        ctx.addIssue({ code: 'custom', path: ['variants', index, 'optionValues'], message: 'Variante repetida' });
      }
      combos.add(combo);
      if (variant.compareAtPrice && Number(variant.compareAtPrice) <= Number(variant.price)) {
        ctx.addIssue({
          code: 'custom',
          path: ['variants', index, 'compareAtPrice'],
          message: 'Debe ser mayor que el precio',
        });
      }
      if (variant.sku) {
        const sku = variant.sku.toLowerCase();
        if (skus.has(sku)) ctx.addIssue({ code: 'custom', path: ['variants', index, 'sku'], message: 'SKU repetido' });
        skus.add(sku);
      }
    });
  });
export type ProductInput = z.input<typeof productInputSchema>;
export type ProductData = z.output<typeof productInputSchema>;

// ---------- Responses ----------

export type ProductListItem = {
  id: number;
  title: string;
  handle: string;
  status: ProductStatus;
  vendor: string | null;
  productType: string | null;
  variantsCount: number;
  /** Imagen principal (url relativa a la API) o null. */
  imageUrl: string | null;
  /** Rango de precios de lista de sus variantes (null si ninguna tiene precio). */
  minPrice: string | null;
  maxPrice: string | null;
  currency: string;
  /** Tiendas donde está el producto (las que el usuario puede ver); vacío = aún en ninguna. */
  shops: { id: number; name: string }[];
  /** Variantes que controlan stock y su disponible total ("50 en existencias para 3 variantes"). */
  trackedVariants: number;
  available: number;
  updatedAt: string;
};

/** Acciones en bloque sobre productos seleccionados en la lista. */
export const PRODUCT_BULK_ACTIONS = ['activate', 'draft', 'archive', 'delete'] as const;
export type ProductBulkAction = (typeof PRODUCT_BULK_ACTIONS)[number];

export const productBulkSchema = z.object({
  action: z.enum(PRODUCT_BULK_ACTIONS, 'Acción inválida'),
  ids: z
    .array(z.number().int().positive())
    .min(1, 'Selecciona al menos un producto')
    .max(250, 'Máximo 250 productos por acción')
    .transform((ids) => [...new Set(ids)]),
});
export type ProductBulkInput = z.input<typeof productBulkSchema>;
export type ProductBulkData = z.output<typeof productBulkSchema>;
export type ProductBulkResponse = { affected: number };

/**
 * Exportar productos a CSV (formato de Shopify). `spreadsheet`: con marca UTF-8 (BOM) para que Excel o
 * Numbers lean bien las tildes; `plain`: UTF-8 sin BOM, para un editor de texto u otro sistema.
 */
export const PRODUCT_EXPORT_FORMATS = ['spreadsheet', 'plain'] as const;
export type ProductExportFormat = (typeof PRODUCT_EXPORT_FORMATS)[number];

/**
 * Qué exportar: `ids` (página actual o seleccionados) o, sin ids, todos los que cumplen los filtros
 * (búsqueda, estado y tienda; sin filtros = todos los productos).
 */
export const productExportSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1, 'Selecciona al menos un producto')
    .max(250, 'Máximo 250 productos')
    .transform((ids) => [...new Set(ids)])
    .optional(),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => (v ? v : undefined)),
  status: z.enum(PRODUCT_STATUSES).optional(),
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  format: z.enum(PRODUCT_EXPORT_FORMATS, 'Formato inválido').default('spreadsheet'),
});
export type ProductExportInput = z.input<typeof productExportSchema>;
export type ProductExportData = z.output<typeof productExportSchema>;

/** Valores ya usados en el catálogo (sugerencias de tipo, proveedor y etiquetas). */
export type ProductFacetsResponse = { productTypes: string[]; vendors: string[]; tags: string[] };

export type VariantResponse = {
  id: number;
  title: string;
  optionValues: string[];
  sku: string | null;
  barcode: string | null;
  price: string;
  compareAtPrice: string | null;
  cost: string | null;
  tracked: boolean;
  inventoryPolicy: InventoryPolicy;
  requiresShipping: boolean;
  taxable: boolean;
  weight: string | null;
  weightUnit: WeightUnit;
  countryCodeOfOrigin: string | null;
  harmonizedSystemCode: string | null;
  /** Ítem de inventario de la variante (stock por bodega). */
  inventoryItemId: number;
  /** Disponible sumando todas las bodegas. */
  available: number;
  /** Disponible en cada bodega donde la variante tiene stock registrado. */
  levels: { locationId: number; available: number }[];
};

// ---------- Colecciones ----------

/** Manual: solo productos elegidos. Automática: además (o solo) los que cumplen sus condiciones. */
export const COLLECTION_TYPES = ['MANUAL', 'SMART'] as const;
export type CollectionType = (typeof COLLECTION_TYPES)[number];
export type CollectionOption = { id: number; title: string; handle: string; type: CollectionType };

/** Orden de los productos en la tienda (CollectionSortOrder de Shopify). */
export const COLLECTION_SORT_ORDERS = ['BEST_SELLING', 'MOST_RELEVANT', 'ALPHA_ASC', 'ALPHA_DESC', 'PRICE_ASC', 'PRICE_DESC', 'CREATED_DESC', 'CREATED', 'MANUAL'] as const;
export type CollectionSortOrder = (typeof COLLECTION_SORT_ORDERS)[number];

export const COLLECTION_MATCH_TYPES = ['ALL', 'ANY'] as const;
export type CollectionMatchType = (typeof COLLECTION_MATCH_TYPES)[number];

export const COLLECTION_RELATIONS = [
  'EQUALS',
  'NOT_EQUALS',
  'CONTAINS',
  'DOES_NOT_CONTAIN',
  'STARTS_WITH',
  'ENDS_WITH',
  'GREATER_THAN',
  'LESS_THAN',
  'IS_SET',
  'IS_NOT_SET',
] as const;
export type CollectionRelation = (typeof COLLECTION_RELATIONS)[number];

const TEXT_RELATIONS = ['EQUALS', 'NOT_EQUALS', 'CONTAINS', 'DOES_NOT_CONTAIN', 'STARTS_WITH', 'ENDS_WITH'] as const;

/**
 * Condiciones que el ERP sabe evaluar y enviar (modelo de fuentes de Shopify, Admin API 2026-07+). `kind` = qué
 * valor lleva; los de texto, etiqueta, categoría y estado admiten varios valores, el resto uno.
 */
export const COLLECTION_CONDITIONS = {
  PRODUCT_TAG: { kind: 'text', relations: ['EQUALS', 'NOT_EQUALS'] },
  PRODUCT_TITLE: { kind: 'text', relations: TEXT_RELATIONS },
  PRODUCT_TYPE: { kind: 'text', relations: TEXT_RELATIONS },
  PRODUCT_VENDOR: { kind: 'text', relations: TEXT_RELATIONS },
  PRODUCT_CATEGORY: { kind: 'category', relations: ['EQUALS', 'NOT_EQUALS'] },
  PRODUCT_STATUS: { kind: 'status', relations: ['EQUALS', 'NOT_EQUALS'] },
  VARIANT_TITLE: { kind: 'text', relations: TEXT_RELATIONS },
  VARIANT_PRICE: { kind: 'money', relations: ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN'] },
  VARIANT_COMPARE_AT_PRICE: { kind: 'money', relations: ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN', 'IS_SET', 'IS_NOT_SET'] },
  VARIANT_INVENTORY: { kind: 'integer', relations: ['EQUALS', 'GREATER_THAN', 'LESS_THAN'] },
  VARIANT_WEIGHT: { kind: 'weight', relations: ['EQUALS', 'NOT_EQUALS', 'GREATER_THAN', 'LESS_THAN'] },
} as const satisfies Record<string, { kind: 'text' | 'category' | 'status' | 'money' | 'integer' | 'weight'; relations: readonly CollectionRelation[] }>;
export type CollectionConditionField = keyof typeof COLLECTION_CONDITIONS;
export const COLLECTION_CONDITION_FIELDS = Object.keys(COLLECTION_CONDITIONS) as [CollectionConditionField, ...CollectionConditionField[]];

const MULTI_VALUE_KINDS: readonly string[] = ['text', 'category', 'status'];
/** ¿La condición admite varios valores? */
export const isMultiValueCondition = (field: CollectionConditionField) => MULTI_VALUE_KINDS.includes(COLLECTION_CONDITIONS[field].kind);
/** "tiene / no tiene precio de comparación": sin valor. */
export const isValuelessRelation = (relation: CollectionRelation) => relation === 'IS_SET' || relation === 'IS_NOT_SET';
/** Con varios valores: "es A o B" (cualquiera), "no es A ni B" (todos). */
export const defaultValuesMatch = (relation: CollectionRelation): CollectionMatchType =>
  relation === 'NOT_EQUALS' || relation === 'DOES_NOT_CONTAIN' ? 'ALL' : 'ANY';

export const MAX_COLLECTION_CONDITIONS = 60;
export const MAX_COLLECTION_PRODUCTS = 5000;

export const collectionConditionSchema = z
  .object({
    field: z.enum(COLLECTION_CONDITION_FIELDS, 'Condición inválida'),
    relation: z.enum(COLLECTION_RELATIONS, 'Comparación inválida'),
    values: z
      .array(z.string().trim().min(1, 'Escribe un valor').max(255))
      .max(100, 'Máximo 100 valores')
      .default([])
      .transform((list) => [...new Map(list.map((v) => [v.toLowerCase(), v])).values()]),
    /** Varios valores: cumplir alguno (ANY) o todos (ALL). */
    valuesMatch: z.enum(COLLECTION_MATCH_TYPES).optional(),
    /** Solo peso. */
    unit: z.enum(WEIGHT_UNITS).nullish().transform((v) => v ?? null),
    /** Solo categoría: incluir sus subcategorías. */
    includeDescendants: z.boolean().default(true),
  })
  .superRefine((c, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    const { kind, relations } = COLLECTION_CONDITIONS[c.field];
    if (!(relations as readonly string[]).includes(c.relation)) return fail('relation', 'Esa comparación no aplica a esta condición');
    if (isValuelessRelation(c.relation)) return c.values.length > 0 ? fail('values', 'Esta condición no lleva valor') : undefined;
    if (c.values.length === 0) return fail('values', 'Escribe un valor');
    if (!isMultiValueCondition(c.field) && c.values.length > 1) return fail('values', 'Esta condición lleva un solo valor');
    const [value] = c.values;
    if (kind === 'money' && !/^\d{1,14}(\.\d{1,4})?$/.test(value)) fail('values', 'Monto inválido (ej. 19.90)');
    if (kind === 'integer' && !/^-?\d{1,9}$/.test(value)) fail('values', 'Escribe un número entero');
    if (kind === 'weight') {
      if (!/^\d{1,8}(\.\d{1,4})?$/.test(value)) fail('values', 'Peso inválido (ej. 0.5)');
      if (!c.unit) fail('unit', 'Elige la unidad');
    }
    if (kind === 'status' && c.values.some((v) => !(PRODUCT_STATUSES as readonly string[]).includes(v))) fail('values', 'Estado inválido');
    if (kind === 'category' && c.values.some((v) => !/^gid:\/\/shopify\/TaxonomyCategory\/[a-z]{2}(-\d+)*$/.test(v))) fail('values', 'Categoría inválida');
  })
  .transform((c) => ({ ...c, valuesMatch: c.valuesMatch ?? defaultValuesMatch(c.relation) }));
export type CollectionConditionInput = z.input<typeof collectionConditionSchema>;
export type CollectionCondition = z.output<typeof collectionConditionSchema>;

/** Quién entra en la colección: los que cumplen las condiciones + los elegidos a mano (como en Shopify). */
const collectionMembership = {
  /** Cumplir todas las condiciones o cualquiera. */
  matchType: z.enum(COLLECTION_MATCH_TYPES).default('ALL'),
  conditions: z.array(collectionConditionSchema).max(MAX_COLLECTION_CONDITIONS, `Máximo ${MAX_COLLECTION_CONDITIONS} condiciones`).default([]),
  /** Productos elegidos a mano, en orden. */
  productIds: z
    .array(z.number().int().positive())
    .max(MAX_COLLECTION_PRODUCTS, `Máximo ${MAX_COLLECTION_PRODUCTS} productos elegidos a mano`)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  sortOrder: z.enum(COLLECTION_SORT_ORDERS).default('BEST_SELLING'),
};

/** Crear o guardar una colección. Con solo `title` se crea una manual vacía (desde la ficha del producto). */
export const collectionInputSchema = z.object({
  title: z.string().trim().min(1, 'Escribe el nombre de la colección').max(255),
  description: nullableText(50_000),
  imageId: z.number().int().positive().nullish().transform((v) => v ?? null),
  ...collectionMembership,
  seoTitle: nullableText(70),
  seoDescription: nullableText(160),
  handle: z
    .union([z.literal(''), productHandleSchema])
    .nullish()
    .transform((value) => (value ? value : null)),
  /** Tiendas Shopify donde crearla (las que ya la tienen se conservan aunque no se envíen). */
  shopIds: z
    .array(z.number().int().positive())
    .max(100)
    .default([])
    .transform((ids) => [...new Set(ids)]),
  version: z.number().int().positive().optional(),
});
export type CollectionInput = z.input<typeof collectionInputSchema>;
export type CollectionData = z.output<typeof collectionInputSchema>;

/** Vista previa: qué productos entrarían con esas condiciones y productos (sin guardar). */
export const collectionPreviewSchema = z.object({
  ...collectionMembership,
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(24),
});
export type CollectionPreviewInput = z.input<typeof collectionPreviewSchema>;
export type CollectionPreviewData = z.output<typeof collectionPreviewSchema>;

export const collectionsQuerySchema = paginationQuerySchema.extend({
  type: z.enum(COLLECTION_TYPES).optional().catch(undefined),
  shop: productsQuerySchema.shape.shop,
});
export type CollectionsQuery = z.output<typeof collectionsQuerySchema>;

export const collectionBulkDeleteSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .min(1, 'Selecciona al menos una colección')
    .max(250, 'Máximo 250 colecciones por acción')
    .transform((ids) => [...new Set(ids)]),
});

/** Tienda donde está (o se está creando) la colección y el estado de su envío. */
export type CollectionShopSync = ProductShopifySync;

type CollectionRules = {
  matchType: CollectionMatchType;
  conditions: CollectionCondition[];
  /** Nombre de las categorías usadas en las condiciones (GID -> nombre). */
  categoryNames: Record<string, string>;
  /**
   * Usa algo que el ERP aún no edita (exclusiones, subcolecciones, metacampos, variantes sueltas): sus
   * productos los decide Shopify y aquí solo se ven.
   */
  shopifyManaged: boolean;
};

export type CollectionListItem = CollectionOption &
  CollectionRules & {
    imageUrl: string | null;
    productsCount: number;
    shops: { id: number; name: string }[];
    /** Moneda de los montos de las condiciones. */
    currency: string;
    updatedAt: string;
  };

export type CollectionResponse = CollectionOption &
  CollectionRules & {
    description: string | null;
    image: MediaResponse | null;
    sortOrder: CollectionSortOrder;
    productIds: number[];
    productsCount: number;
    seoTitle: string | null;
    seoDescription: string | null;
    shopify: CollectionShopSync[];
    currency: string;
    version: number;
    createdAt: string;
    updatedAt: string;
  };

/** Producto de una colección (cuadrícula "Artículos de la colección"). `selected` = elegido a mano. */
export type CollectionProduct = {
  id: number;
  title: string;
  status: ProductStatus;
  imageUrl: string | null;
  minPrice: string | null;
  maxPrice: string | null;
  currency: string;
  selected: boolean;
};

/** Sincronización del producto con una tienda: "done" también cuando llegó de Shopify y no se cambió. */
export type ProductShopifySync = { shopId: number; shopName: string; status: ShopifyPushStatus; message: string | null; pushedAt: string | null };

/** POST .../products/:id/shopify-push: vuelve a poner en cola el envío a sus tiendas. */
export type RetryProductPushResponse = { queued: number };

export type ProductResponse = {
  id: number;
  title: string;
  handle: string;
  description: string | null;
  vendor: string | null;
  productType: string | null;
  /** Categoría de la taxonomía de Shopify. */
  category: TaxonomyCategoryResponse | null;
  status: ProductStatus;
  tags: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  options: { name: string; values: string[] }[];
  /** Imágenes en orden (la primera es la principal). */
  media: MediaResponse[];
  variants: VariantResponse[];
  /** Colecciones donde está (manuales y automáticas). */
  collections: CollectionOption[];
  /** Envío de los cambios a cada tienda Shopify donde está el producto (vacío = no está en ninguna). */
  shopify: ProductShopifySync[];
  /** Moneda de los precios de lista (moneda de reporte de la empresa). */
  currency: string;
  version: number;
  createdAt: string;
  updatedAt: string;
};
