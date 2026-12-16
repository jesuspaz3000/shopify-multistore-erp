import { describe, expect, it } from 'vitest';
import type { CustomerForShopify } from '../../customers/index.js';
import { consentInputs, toAddressInput, toCustomerSnapshot } from './shopify-customer.mapper.js';
import type { ShopifyCustomer } from './shopify-customer.queries.js';

const node = (extra: Partial<ShopifyCustomer> = {}): ShopifyCustomer => ({
  id: 'gid://shopify/Customer/1',
  legacyResourceId: '1',
  firstName: 'Karine',
  lastName: 'Ruby',
  displayName: 'Karine Ruby',
  locale: 'es',
  note: '',
  tags: ['VIP'],
  state: 'ENABLED',
  verifiedEmail: true,
  taxExempt: false,
  taxExemptions: [],
  numberOfOrders: '3',
  amountSpent: { amount: '120.5', currencyCode: 'CAD' },
  updatedAt: '2026-12-01T10:00:00Z',
  defaultEmailAddress: { emailAddress: 'Karine@Example.com', marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN', marketingUpdatedAt: null },
  defaultPhoneNumber: { phoneNumber: '+16135550000', smsMarketingConsent: { state: 'NEVER_SUBSCRIBED', optInLevel: null, collectedFrom: null, updatedAt: null } },
  defaultAddress: { id: 'gid://shopify/MailingAddress/2' },
  addressesV2: {
    nodes: [
      { id: 'gid://shopify/MailingAddress/1', firstName: null, lastName: null, company: null, address1: 'A', address2: null, city: 'Toronto', province: 'Ontario', provinceCode: 'ON', country: 'Canada', countryCodeV2: 'CA', zip: null, phone: null },
      { id: 'gid://shopify/MailingAddress/2', firstName: null, lastName: null, company: null, address1: 'B', address2: null, city: 'Ottawa', province: 'Ontario', provinceCode: 'ON', country: 'Canada', countryCodeV2: 'CA', zip: null, phone: null },
    ],
  },
  ...extra,
});

describe('toCustomerSnapshot', () => {
  it('traduce datos, suscripciones (NEVER_SUBSCRIBED = NOT_SUBSCRIBED) y la dirección predeterminada', () => {
    const snap = toCustomerSnapshot(node());
    expect(snap.values).toMatchObject({ email: 'karine@example.com', numberOfOrders: 3, amountSpent: '120.5', amountSpentCurrency: 'CAD', note: null, state: 'ENABLED' });
    expect(snap.emailConsent?.state).toBe('SUBSCRIBED');
    expect(snap.smsConsent?.state).toBe('NOT_SUBSCRIBED');
    expect(snap.defaultAddressGid).toBe('gid://shopify/MailingAddress/2');
    expect(snap.addresses.map((a) => a.city)).toEqual(['Toronto', 'Ottawa']);
  });

  it('sin acceso a los datos protegidos (nulos) no falla y usa un nombre genérico', () => {
    const snap = toCustomerSnapshot(node({ firstName: null, lastName: null, displayName: '', defaultEmailAddress: null, defaultPhoneNumber: null, state: 'RARO' }));
    expect(snap.values).toMatchObject({ firstName: null, email: null, phone: null, displayName: 'Cliente sin nombre', state: 'DISABLED' });
    expect(snap.emailConsent).toBeNull();
  });
});

describe('ERP -> Shopify', () => {
  const customer = (email: string | null, phone: string | null) =>
    ({ row: { email, phone }, addresses: [], emailMarketing: true, smsMarketing: false }) as unknown as CustomerForShopify;

  it('la región solo va con su código (Shopify no acepta el nombre)', () => {
    const base = { firstName: null, lastName: null, company: null, address1: 'x', address2: null, city: 'Lima', province: 'Lima', countryCode: 'PE', zip: null, phone: null };
    expect(toAddressInput({ ...base, provinceCode: null } as never)).not.toHaveProperty('provinceCode');
    expect(toAddressInput({ ...base, provinceCode: 'LIM' } as never)).toMatchObject({ provinceCode: 'LIM', countryCode: 'PE' });
  });

  it('las suscripciones al crear solo van si hay email o teléfono', () => {
    expect(consentInputs(customer('a@b.co', null))).toEqual({ emailMarketingConsent: { marketingState: 'SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' } });
    expect(consentInputs(customer(null, '+51987654321'))).toEqual({ smsMarketingConsent: { marketingState: 'NOT_SUBSCRIBED', marketingOptInLevel: 'SINGLE_OPT_IN' } });
  });
});
