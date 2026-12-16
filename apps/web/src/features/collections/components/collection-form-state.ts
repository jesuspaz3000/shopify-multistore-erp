import {
  COLLECTION_CONDITIONS,
  type CollectionConditionField,
  type CollectionConditionInput,
  collectionConditionSchema,
  type CollectionInput,
  type CollectionMatchType,
  type CollectionRelation,
  type CollectionResponse,
  type CollectionSortOrder,
  defaultValuesMatch,
  isValuelessRelation,
  type WeightUnit,
} from '@erp/contracts';

// Estado del formulario de colección.

export type ConditionDraft = {
  uid: string;
  field: CollectionConditionField;
  relation: CollectionRelation;
  values: string[];
  valuesMatch: CollectionMatchType;
  unit: WeightUnit;
  includeDescendants: boolean;
};

export type CollectionFormState = {
  title: string;
  description: string;
  image: { id: number; url: string } | null;
  matchType: CollectionMatchType;
  conditions: ConditionDraft[];
  /** Productos elegidos a mano, en orden. */
  productIds: number[];
  sortOrder: CollectionSortOrder;
  seoTitle: string;
  seoDescription: string;
  handle: string;
  /** Tiendas donde se creará al guardar (las que ya la tienen no van aquí). */
  shopIds: number[];
  version?: number;
};

let counter = 0;
const newUid = () => `c${++counter}`;

export function initialState(collection?: CollectionResponse, shopIds: number[] = []): CollectionFormState {
  return {
    title: collection?.title ?? '',
    description: collection?.description ?? '',
    image: collection?.image ? { id: collection.image.id, url: collection.image.url } : null,
    matchType: collection?.matchType ?? 'ALL',
    conditions: (collection?.conditions ?? []).map((c) => ({ ...c, uid: newUid(), unit: c.unit ?? 'KILOGRAMS' })),
    productIds: collection?.productIds ?? [],
    sortOrder: collection?.sortOrder ?? 'BEST_SELLING',
    seoTitle: collection?.seoTitle ?? '',
    seoDescription: collection?.seoDescription ?? '',
    handle: collection?.handle ?? '',
    shopIds: collection ? [] : shopIds,
    version: collection?.version,
  };
}

export function newCondition(field: CollectionConditionField): ConditionDraft {
  const { kind, relations } = COLLECTION_CONDITIONS[field];
  // Lo más habitual: "es" para texto, "es mayor que" para números.
  const relation: CollectionRelation = kind === 'money' || kind === 'integer' || kind === 'weight' ? 'GREATER_THAN' : relations[0];
  return { uid: newUid(), field, relation, values: [], valuesMatch: defaultValuesMatch(relation), unit: 'KILOGRAMS', includeDescendants: true };
}

/** Cambia la comparación: vuelve al "cualquiera/todos" habitual y descarta el valor si no lleva. */
export const withRelation = (c: ConditionDraft, relation: CollectionRelation): ConditionDraft => ({
  ...c,
  relation,
  valuesMatch: defaultValuesMatch(relation),
  values: isValuelessRelation(relation) ? [] : c.values,
});

const toCondition = (c: ConditionDraft): CollectionConditionInput => ({
  field: c.field,
  relation: c.relation,
  values: c.values,
  valuesMatch: c.valuesMatch,
  unit: c.field === 'VARIANT_WEIGHT' ? c.unit : null,
  includeDescendants: c.includeDescendants,
});

/** Cuerpo para la API (lo valida collectionInputSchema). */
export function toInput(state: CollectionFormState): CollectionInput {
  return {
    title: state.title,
    description: state.description,
    imageId: state.image?.id ?? null,
    matchType: state.matchType,
    conditions: state.conditions.map(toCondition),
    productIds: state.productIds,
    sortOrder: state.sortOrder,
    seoTitle: state.seoTitle,
    seoDescription: state.seoDescription,
    handle: state.handle,
    shopIds: state.shopIds,
    version: state.version,
  };
}

/** Lo que define los productos (para la vista previa): solo las condiciones ya completas. */
export const toMembership = (state: CollectionFormState) => ({
  matchType: state.matchType,
  conditions: state.conditions.map(toCondition).filter((c) => collectionConditionSchema.safeParse(c).success),
  productIds: state.productIds,
  sortOrder: state.sortOrder,
});

/** Errores "conditions.1.values" -> por uid ("c3"), para que sigan en su condición aunque se quite otra. */
export function mapErrors(errors: Record<string, string>, state: CollectionFormState): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors).map(([path, message]) => {
      const match = /^conditions\.(\d+)/.exec(path);
      const condition = match ? state.conditions[Number(match[1])] : undefined;
      return [condition?.uid ?? path, message];
    }),
  );
}
