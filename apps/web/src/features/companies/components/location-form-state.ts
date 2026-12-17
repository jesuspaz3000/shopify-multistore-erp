import type { CompanyAddress, CompanyLocationInput, CompanyLocationView } from '@erp/contracts';
import { type AddressDraft, emptyAddress } from '@/features/customers/components/customer-form-state';

// Estado del formulario de una sucursal (en "Nueva empresa" y en la página de la sucursal).

export type ContactOption = { customerId: number; name: string };

export type LocationDraft = {
  name: string;
  externalId: string;
  shipping: CompanyAddress | null;
  billingSame: boolean;
  billing: CompanyAddress | null;
  /** '' = sin condiciones de pago. */
  paymentTermsTemplateGid: string;
  checkoutToDraft: boolean;
  editableShippingAddress: boolean;
  taxRegistrationId: string;
  taxExempt: boolean;
  contacts: ContactOption[];
};

export const emptyLocation = (): LocationDraft => ({
  name: '',
  externalId: '',
  shipping: null,
  billingSame: true,
  billing: null,
  paymentTermsTemplateGid: '',
  checkoutToDraft: false,
  editableShippingAddress: false,
  taxRegistrationId: '',
  taxExempt: false,
  contacts: [],
});

export const locationDraft = (l: CompanyLocationView): LocationDraft => ({
  name: l.name,
  externalId: l.externalId ?? '',
  shipping: l.shippingAddress,
  billingSame: l.billingSameAsShipping,
  billing: l.billingAddress,
  paymentTermsTemplateGid: l.paymentTermsTemplateGid ?? '',
  checkoutToDraft: l.checkoutToDraft,
  editableShippingAddress: l.editableShippingAddress,
  taxRegistrationId: l.taxRegistrationId ?? '',
  taxExempt: l.taxExempt,
  contacts: l.contacts.map(({ customerId, name }) => ({ customerId, name })),
});

/** Lo que se copia de otra sucursal ("Copiar una sucursal existente", como en Shopify). */
export const copyFrom = (l: CompanyLocationView): Partial<LocationDraft> => {
  const d = locationDraft(l);
  return {
    paymentTermsTemplateGid: d.paymentTermsTemplateGid,
    checkoutToDraft: d.checkoutToDraft,
    editableShippingAddress: d.editableShippingAddress,
    taxRegistrationId: d.taxRegistrationId,
    taxExempt: d.taxExempt,
    contacts: d.contacts,
  };
};

export function toLocationInput(d: LocationDraft): CompanyLocationInput {
  return {
    name: d.name.trim(),
    externalId: d.externalId.trim() || null,
    shippingAddress: d.shipping,
    billingSameAsShipping: d.billingSame && !!d.shipping,
    billingAddress: d.billingSame && d.shipping ? null : d.billing,
    paymentTermsTemplateGid: (d.paymentTermsTemplateGid || null) as CompanyLocationInput['paymentTermsTemplateGid'],
    checkoutToDraft: d.checkoutToDraft,
    editableShippingAddress: d.editableShippingAddress,
    taxRegistrationId: d.taxRegistrationId.trim() || null,
    taxExempt: d.taxExempt,
    contactCustomerIds: d.contacts.map((c) => c.customerId),
  };
}

/** El diálogo de direcciones es el de clientes: "Empresa" ahí es el destinatario. */
export const toAddressDraft = (a: CompanyAddress | null): AddressDraft =>
  a
    ? {
        ...emptyAddress(false),
        firstName: a.firstName ?? '',
        lastName: a.lastName ?? '',
        company: a.recipient ?? '',
        address1: a.address1,
        address2: a.address2 ?? '',
        city: a.city ?? '',
        province: a.province ?? '',
        provinceCode: a.zoneCode ?? '',
        countryCode: a.countryCode,
        zip: a.zip ?? '',
        phone: a.phone ?? '',
      }
    : emptyAddress(false);

export const fromAddressDraft = (d: AddressDraft): CompanyAddress => ({
  recipient: d.company.trim() || null,
  firstName: d.firstName.trim() || null,
  lastName: d.lastName.trim() || null,
  address1: d.address1.trim(),
  address2: d.address2.trim() || null,
  city: d.city.trim() || null,
  province: d.province.trim() || null,
  zoneCode: d.provinceCode.trim() || null,
  zip: d.zip.trim() || null,
  countryCode: d.countryCode,
  phone: d.phone.trim() || null,
});

/** Errores de la API ("location.shippingAddress.address1: ...") -> el campo del formulario. */
export function fieldOf(path: string): keyof LocationDraft | 'companyName' | 'companyExternalId' | null {
  const p = path.replace(/^location\./, '');
  if (p.startsWith('shippingAddress')) return 'shipping';
  if (p.startsWith('billingAddress')) return 'billing';
  if (p === 'name') return path.startsWith('location.') ? 'name' : 'companyName';
  if (p === 'externalId') return path.startsWith('location.') ? 'externalId' : 'companyExternalId';
  if (p === 'taxRegistrationId') return 'taxRegistrationId';
  return null;
}
