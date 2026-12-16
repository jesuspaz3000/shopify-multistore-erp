import { type CollectionCondition, type CollectionConditionField, type CollectionMatchType, type CollectionRelation, COLLECTION_CONDITIONS, type WeightUnit } from '@erp/contracts';
import { trimDecimal } from '../../catalog/products/trim-decimal.js';

// Traducción PURA entre las condiciones del ERP y las "fuentes" de una colección de Shopify (Admin API 2026-07+):
// una colección tiene fuentes; cada fuente incluye productos por condiciones tipadas y/o elegidos a mano.

/** Condición del ERP -> campo del input de Shopify y sufijo de su tipo de lectura. */
const TYPES: Record<CollectionConditionField, { input: string; type: string }> = {
  PRODUCT_TAG: { input: 'productTag', type: 'ProductTag' },
  PRODUCT_TITLE: { input: 'productTitle', type: 'ProductTitle' },
  PRODUCT_TYPE: { input: 'productType', type: 'ProductType' },
  PRODUCT_VENDOR: { input: 'productVendor', type: 'ProductVendor' },
  PRODUCT_CATEGORY: { input: 'productCategory', type: 'ProductCategory' },
  PRODUCT_STATUS: { input: 'productStatus', type: 'ProductStatus' },
  VARIANT_TITLE: { input: 'variantTitle', type: 'VariantTitle' },
  VARIANT_PRICE: { input: 'variantPrice', type: 'VariantPrice' },
  VARIANT_COMPARE_AT_PRICE: { input: 'variantCompareAtPrice', type: 'VariantCompareAtPrice' },
  VARIANT_INVENTORY: { input: 'variantInventory', type: 'VariantInventory' },
  VARIANT_WEIGHT: { input: 'variantWeight', type: 'VariantWeight' },
};
const PREFIX = 'CollectionSourceInclusionCondition';
const FIELD_BY_TYPENAME = new Map(Object.entries(TYPES).map(([field, t]) => [PREFIX + t.type, field as CollectionConditionField]));

/** Cada tipo de condición tiene su propio enum de `relation`: GraphQL exige un alias distinto por tipo. */
function conditionFragment(field: CollectionConditionField): string {
  const { input, type } = TYPES[field];
  const { kind } = COLLECTION_CONDITIONS[field];
  const value = {
    text: `matchType ${input}Values: values`,
    status: `matchType ${input}Values: values`,
    category: `matchType ${input}Values: values { category { id } includeDescendants }`,
    money: `${input}Value: value { amount }`,
    integer: `${input}Value: value`,
    weight: `${input}Value: value { value unit }`,
  }[kind];
  return `... on ${PREFIX}${type} { ${input}Relation: relation ${value} }`;
}

/** Campos de `sources` que hacen falta para saber si el ERP puede editar la colección y con qué condiciones. */
export const SOURCES_FIELDS = /* GraphQL */ `
  sources {
    __typename
    id
    ... on CollectionConditionsSource {
      targetType
      shareable
      exclusion { conditions { id } selections(first: 1) { nodes { product { id } } } }
      inclusion {
        matchType
        conditions {
          __typename
          id
          ${(Object.keys(TYPES) as CollectionConditionField[]).map(conditionFragment).join('\n          ')}
        }
        selections(first: 250) { pageInfo { hasNextPage endCursor } nodes { product { id } } }
      }
    }
  }
`;

type RemoteCondition = { __typename: string; id: string; matchType?: CollectionMatchType } & Record<string, unknown>;
type SelectionPage = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { product: { id: string } }[] };
export type ShopifyCollectionSource = {
  __typename: string;
  id: string;
  targetType?: 'PRODUCTS' | 'VARIANTS';
  shareable?: boolean;
  exclusion?: { conditions: { id: string }[]; selections: { nodes: unknown[] } } | null;
  inclusion?: { matchType: CollectionMatchType | null; conditions: RemoteCondition[]; selections: SelectionPage };
};

export type ParsedSources = {
  /** Usa algo que el ERP no edita: sus productos los decide Shopify. */
  shopifyManaged: boolean;
  /** Fuente propia de la colección (undefined = no tiene ninguna). */
  sourceId?: string;
  matchType: CollectionMatchType;
  conditions: CollectionCondition[];
  conditionIds: string[];
  selections?: SelectionPage;
};

/** Fuentes de Shopify -> condiciones del ERP. Solo se edita una fuente de condiciones propia, sin exclusiones. */
export function parseSources(sources: ShopifyCollectionSource[]): ParsedSources {
  const empty = { matchType: 'ALL' as const, conditions: [], conditionIds: [] };
  if (sources.length === 0) return { shopifyManaged: false, ...empty };
  const [source] = sources;
  const excludes = !!source.exclusion && (source.exclusion.conditions.length > 0 || source.exclusion.selections.nodes.length > 0);
  if (sources.length > 1 || !source.inclusion || source.targetType !== 'PRODUCTS' || source.shareable || excludes) return { shopifyManaged: true, ...empty };
  const parsed = source.inclusion.conditions.map(parseCondition);
  return {
    // Una condición que el ERP no conoce (metacampos...): se muestran las demás, pero no se editan.
    shopifyManaged: parsed.includes(undefined),
    sourceId: source.id,
    matchType: source.inclusion.matchType ?? 'ALL',
    conditions: parsed.filter((c) => c !== undefined),
    conditionIds: source.inclusion.conditions.map((c) => c.id),
    selections: source.inclusion.selections,
  };
}

function parseCondition(remote: RemoteCondition): CollectionCondition | undefined {
  const field = FIELD_BY_TYPENAME.get(remote.__typename);
  if (!field) return undefined;
  const { input } = TYPES[field];
  const raw = remote[`${input}Relation`] as string;
  const relation = (raw === 'TAGGED_WITH' ? 'EQUALS' : raw === 'NOT_TAGGED_WITH' ? 'NOT_EQUALS' : raw) as CollectionRelation;
  const base = { field, relation, valuesMatch: remote.matchType ?? 'ANY', unit: null, includeDescendants: true };
  if (!(COLLECTION_CONDITIONS[field].relations as readonly string[]).includes(relation)) return undefined;
  switch (COLLECTION_CONDITIONS[field].kind) {
    case 'text':
    case 'status':
      return { ...base, values: remote[`${input}Values`] as string[] };
    case 'category': {
      const values = remote[`${input}Values`] as { category: { id: string }; includeDescendants: boolean }[];
      // Unas con subcategorías y otras sin ellas: el ERP guarda una sola opción por condición.
      if (new Set(values.map((v) => v.includeDescendants)).size > 1) return undefined;
      return { ...base, values: values.map((v) => v.category.id), includeDescendants: values[0]?.includeDescendants ?? true };
    }
    case 'money': {
      const value = remote[`${input}Value`] as { amount: string } | null;
      return { ...base, values: value ? [trimDecimal(value.amount)] : [] };
    }
    case 'integer':
      return { ...base, values: [String(remote[`${input}Value`])] };
    case 'weight': {
      const value = remote[`${input}Value`] as { value: number; unit: WeightUnit };
      return { ...base, values: [String(value.value)], unit: value.unit };
    }
  }
}

/** Condición del ERP -> CollectionSourceInclusionConditionInput. Los montos van en la moneda de la tienda. */
export function toConditionInput(c: CollectionCondition, currencyCode: string): Record<string, unknown> {
  const { input } = TYPES[c.field];
  const relation = c.field === 'PRODUCT_TAG' ? (c.relation === 'EQUALS' ? 'TAGGED_WITH' : 'NOT_TAGGED_WITH') : c.relation;
  const [value] = c.values;
  switch (COLLECTION_CONDITIONS[c.field].kind) {
    case 'text':
    case 'status':
      return { [input]: { relation, values: c.values, matchType: c.valuesMatch } };
    case 'category':
      return { [input]: { relation, values: c.values.map((categoryId) => ({ categoryId, includeDescendants: c.includeDescendants })), matchType: c.valuesMatch } };
    case 'money':
      return { [input]: { relation, ...(value === undefined ? {} : { value: { amount: value, currencyCode } }) } };
    case 'integer':
      return { [input]: { relation, value: Number(value) } };
    case 'weight':
      return { [input]: { relation, value: { value: Number(value), unit: c.unit ?? 'KILOGRAMS' } } };
  }
}

/** ¿Las condiciones de la tienda ya son las del ERP? (evita borrarlas y volver a crearlas en cada envío). */
export function sameConditions(a: ParsedSources, b: { matchType: CollectionMatchType; conditions: CollectionCondition[] }): boolean {
  if (a.conditions.length !== b.conditions.length) return false;
  if (b.conditions.length > 1 && a.matchType !== b.matchType) return false;
  const key = (c: CollectionCondition) => {
    const numeric = ['money', 'integer', 'weight'].includes(COLLECTION_CONDITIONS[c.field].kind);
    const values = numeric ? c.values.map(Number) : [...c.values].sort();
    return JSON.stringify([c.field, c.relation, values, c.values.length > 1 ? c.valuesMatch : '', c.unit, c.field === 'PRODUCT_CATEGORY' ? c.includeDescendants : '']);
  };
  const keys = b.conditions.map(key).sort();
  return a.conditions.map(key).sort().every((k, i) => k === keys[i]);
}
