// Consultas y mutaciones del Admin API (2026-10) para clientes. Nombre, email, teléfono y direcciones son
// "datos protegidos": la app necesita el acceso de nivel 2 (Dev Dashboard -> Access requests) o Shopify los niega.

const ADDRESS_FIELDS = 'id firstName lastName company address1 address2 city province provinceCode country countryCodeV2 zip phone';

const CUSTOMER_FIELDS = /* GraphQL */ `
  id
  legacyResourceId
  firstName
  lastName
  displayName
  locale
  note
  tags
  state
  verifiedEmail
  taxExempt
  taxExemptions
  numberOfOrders
  amountSpent { amount currencyCode }
  updatedAt
  defaultEmailAddress { emailAddress marketingState marketingOptInLevel marketingUpdatedAt }
  defaultPhoneNumber { phoneNumber smsMarketingConsent { state optInLevel collectedFrom updatedAt } }
  defaultAddress { id }
  addressesV2(first: 20) { nodes { ${ADDRESS_FIELDS} } }
`;

/** Clientes de la tienda (25 por página: con sus direcciones queda muy por debajo del costo máximo). */
export const CUSTOMERS_QUERY = /* GraphQL */ `
  query ImportCustomers($after: String, $query: String) {
    customers(first: 25, after: $after, query: $query, sortKey: UPDATED_AT) {
      pageInfo { hasNextPage endCursor }
      nodes { ${CUSTOMER_FIELDS} }
    }
  }
`;

export const CUSTOMER_QUERY = /* GraphQL */ `
  query Customer($id: ID!) {
    customer(id: $id) { ${CUSTOMER_FIELDS} }
  }
`;

const SAVED = `customer { ${CUSTOMER_FIELDS} } userErrors { field message }`;

export const CUSTOMER_CREATE_MUTATION = /* GraphQL */ `
  mutation CustomerCreate($input: CustomerInput!) {
    customerCreate(input: $input) { ${SAVED} }
  }
`;

export const CUSTOMER_UPDATE_MUTATION = /* GraphQL */ `
  mutation CustomerUpdate($input: CustomerInput!) {
    customerUpdate(input: $input) { ${SAVED} }
  }
`;

export const CUSTOMER_DELETE_MUTATION = /* GraphQL */ `
  mutation CustomerDelete($input: CustomerDeleteInput!) {
    customerDelete(input: $input) { deletedCustomerId userErrors { field message } }
  }
`;

export const ADDRESS_CREATE_MUTATION = /* GraphQL */ `
  mutation CustomerAddressCreate($customerId: ID!, $address: MailingAddressInput!, $setAsDefault: Boolean) {
    customerAddressCreate(customerId: $customerId, address: $address, setAsDefault: $setAsDefault) { address { id } userErrors { field message } }
  }
`;

export const ADDRESS_UPDATE_MUTATION = /* GraphQL */ `
  mutation CustomerAddressUpdate($customerId: ID!, $addressId: ID!, $address: MailingAddressInput!, $setAsDefault: Boolean) {
    customerAddressUpdate(customerId: $customerId, addressId: $addressId, address: $address, setAsDefault: $setAsDefault) {
      address { id }
      userErrors { field message }
    }
  }
`;

export const ADDRESS_DELETE_MUTATION = /* GraphQL */ `
  mutation CustomerAddressDelete($customerId: ID!, $addressId: ID!) {
    customerAddressDelete(customerId: $customerId, addressId: $addressId) { deletedAddressId userErrors { field message } }
  }
`;

export const EMAIL_CONSENT_MUTATION = /* GraphQL */ `
  mutation CustomerEmailConsent($input: CustomerEmailMarketingConsentUpdateInput!) {
    customerEmailMarketingConsentUpdate(input: $input) { userErrors { field message } }
  }
`;

export const SMS_CONSENT_MUTATION = /* GraphQL */ `
  mutation CustomerSmsConsent($input: CustomerSmsMarketingConsentUpdateInput!) {
    customerSmsMarketingConsentUpdate(input: $input) { userErrors { field message } }
  }
`;

export type UserErrors = { field: string[] | null; message: string }[];

export type ShopifyAddress = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  company: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  provinceCode: string | null;
  country: string | null;
  countryCodeV2: string | null;
  zip: string | null;
  phone: string | null;
};

export type ShopifyCustomer = {
  id: string;
  legacyResourceId: string;
  firstName: string | null;
  lastName: string | null;
  displayName: string;
  locale: string | null;
  note: string | null;
  tags: string[];
  state: string;
  verifiedEmail: boolean;
  taxExempt: boolean;
  taxExemptions: string[];
  numberOfOrders: string;
  amountSpent: { amount: string; currencyCode: string };
  updatedAt: string;
  defaultEmailAddress: { emailAddress: string; marketingState: string; marketingOptInLevel: string | null; marketingUpdatedAt: string | null } | null;
  defaultPhoneNumber: { phoneNumber: string; smsMarketingConsent: { state: string; optInLevel: string | null; collectedFrom: string | null; updatedAt: string | null } | null } | null;
  defaultAddress: { id: string } | null;
  addressesV2: { nodes: ShopifyAddress[] };
};
