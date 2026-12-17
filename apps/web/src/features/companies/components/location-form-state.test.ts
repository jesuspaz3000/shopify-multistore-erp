import { describe, expect, it } from 'vitest';
import { emptyLocation, fieldOf, fromAddressDraft, toAddressDraft, toLocationInput } from './location-form-state';

const address = {
  recipient: 'Compras',
  firstName: null,
  lastName: null,
  address1: '151 O’Connor St',
  address2: null,
  city: 'Ottawa',
  province: 'Ontario',
  zoneCode: 'ON',
  zip: 'K2P 2L8',
  countryCode: 'CA',
  phone: null,
};

describe('formulario de sucursal', () => {
  it('la dirección va y vuelve del diálogo de direcciones (destinatario y región incluidos)', () => {
    const draft = toAddressDraft(address);
    expect(draft).toMatchObject({ company: 'Compras', provinceCode: 'ON', countryCode: 'CA' });
    expect(fromAddressDraft(draft)).toEqual(address);
  });

  it('con "misma dirección" no se envía la de facturación; sin dirección de envío, tampoco se marca', () => {
    const same = toLocationInput({ ...emptyLocation(), name: ' Centro ', shipping: address, billing: { ...address, city: 'Toronto' } });
    expect(same).toMatchObject({ name: 'Centro', billingSameAsShipping: true, billingAddress: null, paymentTermsTemplateGid: null, externalId: null });
    const none = toLocationInput({ ...emptyLocation(), name: 'Norte', billingSame: true, billing: address });
    expect(none).toMatchObject({ shippingAddress: null, billingSameAsShipping: false, billingAddress: address });
  });

  it('los clientes se envían por id y los errores de la API caen en su campo', () => {
    expect(toLocationInput({ ...emptyLocation(), name: 'X', contacts: [{ customerId: 7, name: 'Karine' }] }).contactCustomerIds).toEqual([7]);
    expect(fieldOf('location.shippingAddress.address1')).toBe('shipping');
    expect(fieldOf('name')).toBe('companyName');
    expect(fieldOf('location.name')).toBe('name');
    expect(fieldOf('location.taxRegistrationId')).toBe('taxRegistrationId');
  });
});
