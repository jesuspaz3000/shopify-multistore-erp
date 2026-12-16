import { customerInputSchema } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { emptyAddress, initialState, mapErrors, removeAddress, toInput, upsertAddress } from './customer-form-state';

describe('customer-form-state', () => {
  it('nuevo cliente: vacío no es válido; con nombre sí (y el teléfono se limpia a E.164)', () => {
    const state = initialState(undefined, 7);
    expect(customerInputSchema.safeParse(toInput(state)).success).toBe(false);
    const parsed = customerInputSchema.parse(toInput({ ...state, firstName: 'Ana', phone: '+51 987 654 321' }));
    expect(parsed).toMatchObject({ shopId: 7, firstName: 'Ana', phone: '+51987654321', email: null });
  });

  it('direcciones: la nueva predeterminada desmarca la anterior y al quitarla pasa a la primera', () => {
    const a = { ...emptyAddress(true), city: 'Lima' };
    const b = { ...emptyAddress(true), city: 'Cusco' };
    const both = upsertAddress([a], b);
    expect(both.map((x) => x.isDefault)).toEqual([false, true]);
    expect(removeAddress(both, b.uid)).toEqual([{ ...a, isDefault: true }]);
  });

  it('los errores de una dirección quedan en ella (por uid)', () => {
    const state = { ...initialState(), addresses: [emptyAddress(true), emptyAddress(false)] };
    expect(mapErrors({ 'addresses.1.address1': 'x', email: 'y' }, state)).toEqual({ [`${state.addresses[1].uid}.address1`]: 'x', email: 'y' });
  });
});
