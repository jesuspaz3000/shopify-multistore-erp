import type { CustomerInput, CustomerResponse } from '@erp/contracts';

// Estado del formulario de cliente.

export type AddressDraft = {
  uid: string;
  /** Dirección ya guardada (sin id = nueva). */
  id?: number;
  firstName: string;
  lastName: string;
  company: string;
  address1: string;
  address2: string;
  city: string;
  province: string;
  provinceCode: string;
  countryCode: string;
  zip: string;
  phone: string;
  isDefault: boolean;
};

export type CustomerFormState = {
  /** Tienda donde vive (solo al crear; null = solo en el ERP). */
  shopId: number | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** Idioma de las notificaciones ("es", "en"…; vacío = el de la tienda). */
  locale: string;
  note: string;
  tags: string[];
  taxExempt: boolean;
  emailMarketing: boolean;
  smsMarketing: boolean;
  addresses: AddressDraft[];
  version?: number;
};

let counter = 0;
const newUid = () => `a${++counter}`;

export const emptyAddress = (isDefault: boolean, countryCode = ''): AddressDraft => ({
  uid: newUid(),
  firstName: '',
  lastName: '',
  company: '',
  address1: '',
  address2: '',
  city: '',
  province: '',
  provinceCode: '',
  countryCode,
  zip: '',
  phone: '',
  isDefault,
});

export function initialState(customer?: CustomerResponse, shopId: number | null = null): CustomerFormState {
  return {
    shopId: customer ? (customer.shop?.id ?? null) : shopId,
    firstName: customer?.firstName ?? '',
    lastName: customer?.lastName ?? '',
    email: customer?.email ?? '',
    phone: customer?.phone ?? '',
    locale: customer?.locale ?? '',
    note: customer?.note ?? '',
    tags: customer?.tags ?? [],
    taxExempt: customer?.taxExempt ?? false,
    emailMarketing: customer?.emailMarketingState === 'SUBSCRIBED',
    smsMarketing: customer?.smsMarketingState === 'SUBSCRIBED',
    addresses: (customer?.addresses ?? []).map((a) => ({
      uid: newUid(),
      id: a.id,
      firstName: a.firstName ?? '',
      lastName: a.lastName ?? '',
      company: a.company ?? '',
      address1: a.address1 ?? '',
      address2: a.address2 ?? '',
      city: a.city ?? '',
      province: a.province ?? '',
      provinceCode: a.provinceCode ?? '',
      countryCode: a.countryCode ?? '',
      zip: a.zip ?? '',
      phone: a.phone ?? '',
      isDefault: a.isDefault,
    })),
    version: customer?.version,
  };
}

/** Cuerpo para la API (lo valida customerInputSchema). */
export function toInput(state: CustomerFormState): CustomerInput {
  return {
    shopId: state.shopId,
    firstName: state.firstName,
    lastName: state.lastName,
    email: state.email,
    phone: state.phone,
    locale: state.locale,
    note: state.note,
    tags: state.tags,
    taxExempt: state.taxExempt,
    emailMarketing: state.emailMarketing,
    smsMarketing: state.smsMarketing,
    addresses: state.addresses.map((a) => ({
      id: a.id,
      firstName: a.firstName,
      lastName: a.lastName,
      company: a.company,
      address1: a.address1,
      address2: a.address2,
      city: a.city,
      province: a.province,
      provinceCode: a.provinceCode,
      countryCode: a.countryCode,
      zip: a.zip,
      phone: a.phone,
      isDefault: a.isDefault,
    })),
    version: state.version,
  };
}

/** Quita una dirección; si era la predeterminada, pasa a serlo la primera que quede. */
export function removeAddress(list: AddressDraft[], uid: string): AddressDraft[] {
  const rest = list.filter((a) => a.uid !== uid);
  return rest.length > 0 && !rest.some((a) => a.isDefault) ? rest.map((a, i) => ({ ...a, isDefault: i === 0 })) : rest;
}

/** Guarda la dirección editada (nueva o existente); si se marca predeterminada, las demás dejan de serlo. */
export function upsertAddress(list: AddressDraft[], address: AddressDraft): AddressDraft[] {
  const exists = list.some((a) => a.uid === address.uid);
  const next = exists ? list.map((a) => (a.uid === address.uid ? address : a)) : [...list, address];
  const withDefault = address.isDefault ? next.map((a) => ({ ...a, isDefault: a.uid === address.uid })) : next;
  return withDefault.some((a) => a.isDefault) ? withDefault : withDefault.map((a, i) => ({ ...a, isDefault: i === 0 }));
}

/** Errores "addresses.1.city" -> "{uid}.city" (siguen en su dirección aunque se quite otra). */
export function mapErrors(errors: Record<string, string>, state: CustomerFormState): Record<string, string> {
  return Object.fromEntries(
    Object.entries(errors).map(([path, message]) => {
      const match = /^addresses\.(\d+)\.?(.*)$/.exec(path);
      const address = match ? state.addresses[Number(match[1])] : undefined;
      return [address ? `${address.uid}${match![2] ? `.${match![2]}` : ''}` : path, message];
    }),
  );
}
