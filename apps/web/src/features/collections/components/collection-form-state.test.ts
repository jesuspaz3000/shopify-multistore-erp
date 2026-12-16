import { collectionInputSchema } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { conditionText } from '../collection-labels';
import { initialState, mapErrors, newCondition, toInput, toMembership, withRelation } from './collection-form-state';

describe('formulario de colección', () => {
  it('vacío solo le falta el nombre', () => {
    const result = collectionInputSchema.safeParse(toInput(initialState()));
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual(['title']);
  });

  it('la vista previa ignora las condiciones a medio escribir; al guardar dan error en su fila', () => {
    const price = { ...newCondition('VARIANT_PRICE'), values: ['200'] };
    const tag = newCondition('PRODUCT_TAG');
    const state = { ...initialState(), title: 'X', conditions: [price, tag] };
    expect(toMembership(state).conditions).toHaveLength(1);
    const issues = collectionInputSchema.safeParse(toInput(state)).error!.issues;
    expect(mapErrors(Object.fromEntries(issues.map((i) => [i.path.join('.'), i.message])), state)).toEqual({ [tag.uid]: 'Escribe un valor' });
  });

  it('cambiar la comparación ajusta cómo se combinan los valores', () => {
    const tag = { ...newCondition('PRODUCT_TAG'), values: ['a', 'b'] };
    expect(withRelation(tag, 'NOT_EQUALS')).toMatchObject({ valuesMatch: 'ALL', values: ['a', 'b'] });
    expect(withRelation({ ...newCondition('VARIANT_COMPARE_AT_PRICE'), values: ['5'] }, 'IS_SET').values).toEqual([]);
  });

  it('describe las condiciones en español', () => {
    const base = { valuesMatch: 'ANY' as const, unit: null, includeDescendants: true };
    const sports = 'gid://shopify/TaxonomyCategory/sg-4';
    expect(conditionText({ ...base, field: 'VARIANT_PRICE', relation: 'LESS_THAN', values: ['800'] }, 'USD', {})).toBe('Precio es menor que USD 800');
    expect(conditionText({ ...base, field: 'PRODUCT_TAG', relation: 'EQUALS', values: ['A', 'B', 'C'] }, 'USD', {})).toBe('Etiqueta es A, B o C');
    expect(conditionText({ ...base, field: 'PRODUCT_CATEGORY', relation: 'EQUALS', values: [sports] }, 'USD', { [sports]: 'Deportes' })).toBe('Categoría es Deportes');
    expect(conditionText({ ...base, field: 'VARIANT_COMPARE_AT_PRICE', relation: 'IS_NOT_SET', values: [] }, 'USD', {})).toBe('Precio de comparación está vacío');
  });
});
