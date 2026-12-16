import {
  COLLECTION_CONDITIONS,
  type CollectionCondition,
  type CollectionConditionField,
  type CollectionRelation,
  type CollectionSortOrder,
  type ProductStatus,
} from '@erp/contracts';
import { PRODUCT_STATUS_LABELS, WEIGHT_UNIT_LABELS } from '@/features/products/product-labels';

export const CONDITION_LABELS: Record<CollectionConditionField, string> = {
  PRODUCT_TAG: 'Etiqueta',
  PRODUCT_TITLE: 'Título',
  PRODUCT_TYPE: 'Tipo',
  PRODUCT_VENDOR: 'Proveedor',
  PRODUCT_CATEGORY: 'Categoría',
  PRODUCT_STATUS: 'Estado',
  VARIANT_PRICE: 'Precio',
  VARIANT_COMPARE_AT_PRICE: 'Precio de comparación',
  VARIANT_INVENTORY: 'Existencias',
  VARIANT_WEIGHT: 'Peso',
  VARIANT_TITLE: 'Título de la variante',
};

const TEXT: Record<CollectionRelation, string> = {
  EQUALS: 'es',
  NOT_EQUALS: 'no es',
  CONTAINS: 'contiene',
  DOES_NOT_CONTAIN: 'no contiene',
  STARTS_WITH: 'empieza con',
  ENDS_WITH: 'termina en',
  GREATER_THAN: 'es mayor que',
  LESS_THAN: 'es menor que',
  IS_SET: 'tiene valor',
  IS_NOT_SET: 'está vacío',
};

/** Comparación según el tipo de dato: "es" para texto, "es igual a" para números. */
export function relationLabel(field: CollectionConditionField, relation: CollectionRelation): string {
  const numeric = ['money', 'integer', 'weight'].includes(COLLECTION_CONDITIONS[field].kind);
  if (numeric && relation === 'EQUALS') return 'es igual a';
  if (numeric && relation === 'NOT_EQUALS') return 'no es igual a';
  return TEXT[relation];
}

function valueLabel(c: Pick<CollectionCondition, 'field' | 'unit'>, value: string, currency: string, categoryNames: Record<string, string>): string {
  switch (COLLECTION_CONDITIONS[c.field].kind) {
    case 'money':
      return `${currency} ${value}`;
    case 'weight':
      return `${value} ${WEIGHT_UNIT_LABELS[c.unit ?? 'KILOGRAMS']}`;
    case 'status':
      return PRODUCT_STATUS_LABELS[value as ProductStatus]?.label ?? value;
    case 'category':
      return categoryNames[value] ?? value.split('/').pop()!;
    default:
      return value;
  }
}

/** "Precio es menor que USD 800", "Etiqueta es Verano o Regalo". */
export function conditionText(c: CollectionCondition, currency: string, categoryNames: Record<string, string>): string {
  const values = c.values.map((v) => valueLabel(c, v, currency, categoryNames));
  const list = values.length > 1 ? `${values.slice(0, -1).join(', ')} ${c.valuesMatch === 'ALL' ? 'y' : 'o'} ${values.at(-1)}` : (values[0] ?? '');
  return `${CONDITION_LABELS[c.field]} ${relationLabel(c.field, c.relation)} ${list}`.trim();
}

export const SORT_LABELS: Record<CollectionSortOrder, string> = {
  BEST_SELLING: 'Más vendidos',
  MOST_RELEVANT: 'Más relevantes',
  ALPHA_ASC: 'Título del producto, A-Z',
  ALPHA_DESC: 'Título del producto, Z-A',
  PRICE_DESC: 'Precio más alto',
  PRICE_ASC: 'Precio más bajo',
  CREATED_DESC: 'Más recientes',
  CREATED: 'Más antiguos',
  MANUAL: 'Manual',
};
