import { COLLECTION_CONDITIONS, type CollectionCondition, type CollectionConditionField, type CollectionRelation } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { parseSources, sameConditions, type ShopifyCollectionSource, toConditionInput } from './collection-source.mapper.js';

const source = (conditions: unknown[], extra: Partial<ShopifyCollectionSource> = {}) =>
  ({
    __typename: 'CollectionConditionsSource',
    id: 'src',
    targetType: 'PRODUCTS',
    shareable: false,
    exclusion: null,
    inclusion: { matchType: 'ANY', conditions, selections: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } },
    ...extra,
  }) as ShopifyCollectionSource;
const condition = (field: CollectionConditionField, relation: CollectionRelation, values: string[], extra: Partial<CollectionCondition> = {}): CollectionCondition => ({
  field,
  relation,
  values,
  valuesMatch: 'ANY',
  unit: null,
  includeDescendants: true,
  ...extra,
});

describe('fuentes de colecciones de Shopify', () => {
  it('sin fuentes es una manual editable', () => {
    expect(parseSources([])).toMatchObject({ shopifyManaged: false, conditions: [] });
  });

  it('traduce etiquetas, precio, peso y categoría', () => {
    const p = 'CollectionSourceInclusionCondition';
    const parsed = parseSources([
      source([
        { __typename: `${p}ProductTag`, id: '1', productTagRelation: 'TAGGED_WITH', matchType: 'ALL', productTagValues: ['a', 'b'] },
        { __typename: `${p}VariantPrice`, id: '2', variantPriceRelation: 'LESS_THAN', variantPriceValue: { amount: '800.0' } },
        { __typename: `${p}VariantWeight`, id: '3', variantWeightRelation: 'EQUALS', variantWeightValue: { value: 1.5, unit: 'POUNDS' } },
        { __typename: `${p}ProductCategory`, id: '4', productCategoryRelation: 'EQUALS', matchType: 'ANY', productCategoryValues: [{ category: { id: 'g' }, includeDescendants: false }] },
      ]),
    ]);
    expect(parsed).toMatchObject({ shopifyManaged: false, sourceId: 'src', matchType: 'ANY', conditionIds: ['1', '2', '3', '4'] });
    expect(parsed.conditions).toEqual([
      condition('PRODUCT_TAG', 'EQUALS', ['a', 'b'], { valuesMatch: 'ALL' }),
      condition('VARIANT_PRICE', 'LESS_THAN', ['800']),
      condition('VARIANT_WEIGHT', 'EQUALS', ['1.5'], { unit: 'POUNDS' }),
      condition('PRODUCT_CATEGORY', 'EQUALS', ['g'], { includeDescendants: false }),
    ]);
  });

  it('lo que el ERP no edita lo decide Shopify', () => {
    const excluded = { conditions: [{ id: 'x' }], selections: { nodes: [] } };
    for (const sources of [
      [source([]), source([])],
      [source([], { shareable: true })],
      [source([], { targetType: 'VARIANTS' })],
      [source([], { exclusion: excluded })],
      [source([{ __typename: 'CollectionSourceInclusionConditionProductMetafield', id: '1' }])],
    ]) {
      expect(parseSources(sources).shopifyManaged).toBe(true);
    }
  });

  it('envía los montos en la moneda de la tienda y las etiquetas con su comparación', () => {
    expect(toConditionInput(condition('VARIANT_PRICE', 'LESS_THAN', ['800']), 'PEN')).toEqual({
      variantPrice: { relation: 'LESS_THAN', value: { amount: '800', currencyCode: 'PEN' } },
    });
    expect(toConditionInput(condition('PRODUCT_TAG', 'NOT_EQUALS', ['a']), 'PEN')).toMatchObject({ productTag: { relation: 'NOT_TAGGED_WITH' } });
    expect(toConditionInput(condition('VARIANT_COMPARE_AT_PRICE', 'IS_SET', []), 'PEN')).toEqual({ variantCompareAtPrice: { relation: 'IS_SET' } });
    expect(Object.keys(COLLECTION_CONDITIONS)).toHaveLength(11);
  });

  it('reconoce condiciones iguales aunque cambien el orden o los decimales', () => {
    const a = { ...parseSources([]), conditions: [condition('VARIANT_PRICE', 'LESS_THAN', ['800']), condition('PRODUCT_TAG', 'EQUALS', ['b', 'a'])] };
    const b = [condition('PRODUCT_TAG', 'EQUALS', ['a', 'b']), condition('VARIANT_PRICE', 'LESS_THAN', ['800.00'])];
    expect(sameConditions(a, { matchType: 'ALL', conditions: b })).toBe(true);
    expect(sameConditions(a, { matchType: 'ANY', conditions: b })).toBe(false);
    expect(sameConditions(a, { matchType: 'ALL', conditions: b.slice(1) })).toBe(false);
  });
});
