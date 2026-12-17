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
  createdAt
  updatedAt
  defaultEmailAddress { emailAddress marketingState marketingOptInLevel marketingUpdatedAt }
  defaultPhoneNumber { phoneNumber smsMarketingConsent { state optInLevel collectedFrom updatedAt } }
  defaultAddress { id }
  addressesV2(first: 20) { nodes { ${ADDRESS_FIELDS} } }
`;

const COMPANY_ADDRESS_FIELDS = 'recipient firstName lastName companyName address1 address2 city province zoneCode zip countryCode phone';

const LOCATION_FIELDS = `id name externalId phone locale note currency createdAt updatedAt
  ordersCount { count }
  totalSpent { amount }
  buyerExperienceConfiguration { checkoutToDraft editableShippingAddress paymentTermsTemplate { id } }
  taxSettings { taxRegistrationId taxExempt }
  billingAddress { ${COMPANY_ADDRESS_FIELDS} }
  shippingAddress { ${COMPANY_ADDRESS_FIELDS} }`;

const COMPANY_FIELDS = 'id name externalId note customerSince createdAt updatedAt mainContact { id } ordersCount { count } totalSpent { amount currencyCode }';

/** Empresas (B2B) del cliente con su rol en cada ubicación. Solo si la tienda tiene B2B. */
const B2B_FIELDS = /* GraphQL */ `
  companyContactProfiles {
    id title locale createdAt updatedAt
    company { ${COMPANY_FIELDS} }
    roleAssignments(first: 10) { pageInfo { hasNextPage } nodes { id role { id name } companyLocation { ${LOCATION_FIELDS} } } }
  }
`;

/** Crédito en tienda. Solo con el permiso read_store_credit_accounts. */
const CREDIT_FIELDS = 'storeCreditAccounts(first: 10) { nodes { id createdAt balance { amount currencyCode } } }';

export type CustomerExtras = { b2b: boolean; credit: boolean };

/**
 * Clientes de la tienda. 25 por página con sus direcciones; con empresas, 5 (cada permiso trae su ubicación con
 * dos direcciones) y con solo crédito, 15: así la consulta queda muy por debajo del costo máximo de Shopify (1000).
 */
export function customersQuery({ b2b, credit }: CustomerExtras): { query: string; pageSize: number } {
  return {
    pageSize: b2b ? 5 : credit ? 15 : 25,
    query: /* GraphQL */ `
      query ImportCustomers($first: Int!, $after: String, $query: String) {
        customers(first: $first, after: $after, query: $query, sortKey: UPDATED_AT) {
          pageInfo { hasNextPage endCursor }
          nodes { ${CUSTOMER_FIELDS} ${b2b ? B2B_FIELDS : ''} ${credit ? CREDIT_FIELDS : ''} }
        }
      }
    `,
  };
}

/** ¿La tienda tiene B2B? Sin acceso, Shopify responde con error en cualquier consulta de empresas. */
export const B2B_PROBE_QUERY = /* GraphQL */ `
  query B2bProbe {
    companies(first: 1) { nodes { id } }
  }
`;

/** Contactos de la empresa con su rol en cada sucursal (la sucursal va por GID: ya viene en locations). */
const MEMBER_FIELDS = `id title locale createdAt updatedAt customer { id }
  roleAssignments(first: 5) { pageInfo { hasNextPage } nodes { id role { id name } companyLocation { id } } }`;

/**
 * Empresas cambiadas (nombre, nota, contacto principal, sucursales, contactos): no cambian el updatedAt del cliente.
 * De a 3 por página: con 10 sucursales y 10 contactos cada una, la consulta queda por debajo del costo máximo (1000).
 */
export const COMPANIES_QUERY = /* GraphQL */ `
  query ImportCompanies($after: String, $query: String) {
    companies(first: 3, after: $after, query: $query, sortKey: UPDATED_AT) {
      pageInfo { hasNextPage endCursor }
      nodes {
        ${COMPANY_FIELDS}
        locations(first: 10) { pageInfo { hasNextPage } nodes { ${LOCATION_FIELDS} } }
        contacts(first: 10) { pageInfo { hasNextPage } nodes { ${MEMBER_FIELDS} } }
      }
    }
  }
`;

// ---------- Empresas: envío desde el ERP ----------

const USER_ERRORS = 'userErrors { field message code }';

/** Roles de la empresa ("Ordering only", "Location admin"): cada empresa tiene los suyos. */
export const COMPANY_ROLES_QUERY = /* GraphQL */ `
  query CompanyRoles($id: ID!) {
    company(id: $id) { id contactRoles(first: 10) { nodes { id name } } }
  }
`;

export const COMPANY_CREATE_MUTATION = /* GraphQL */ `
  mutation CompanyCreate($input: CompanyCreateInput!) {
    companyCreate(input: $input) { company { id updatedAt locations(first: 1) { nodes { id } } } ${USER_ERRORS} }
  }
`;

export const COMPANY_UPDATE_MUTATION = /* GraphQL */ `
  mutation CompanyUpdate($companyId: ID!, $input: CompanyInput!) {
    companyUpdate(companyId: $companyId, input: $input) { company { id updatedAt } ${USER_ERRORS} }
  }
`;

export const COMPANY_DELETE_MUTATION = /* GraphQL */ `
  mutation CompanyDelete($id: ID!) {
    companyDelete(id: $id) { deletedCompanyId ${USER_ERRORS} }
  }
`;

export const COMPANY_LOCATION_CREATE_MUTATION = /* GraphQL */ `
  mutation CompanyLocationCreate($companyId: ID!, $input: CompanyLocationInput!) {
    companyLocationCreate(companyId: $companyId, input: $input) { companyLocation { id } ${USER_ERRORS} }
  }
`;

export const COMPANY_LOCATION_UPDATE_MUTATION = /* GraphQL */ `
  mutation CompanyLocationUpdate($companyLocationId: ID!, $input: CompanyLocationUpdateInput!) {
    companyLocationUpdate(companyLocationId: $companyLocationId, input: $input) { companyLocation { id } ${USER_ERRORS} }
  }
`;

export const COMPANY_LOCATION_DELETE_MUTATION = /* GraphQL */ `
  mutation CompanyLocationDelete($companyLocationId: ID!) {
    companyLocationDelete(companyLocationId: $companyLocationId) { deletedCompanyLocationId ${USER_ERRORS} }
  }
`;

export const COMPANY_LOCATION_ASSIGN_ADDRESS_MUTATION = /* GraphQL */ `
  mutation CompanyLocationAssignAddress($locationId: ID!, $address: CompanyAddressInput!, $addressTypes: [CompanyAddressType!]!) {
    companyLocationAssignAddress(locationId: $locationId, address: $address, addressTypes: $addressTypes) { addresses { id } ${USER_ERRORS} }
  }
`;

export const COMPANY_LOCATION_TAX_MUTATION = /* GraphQL */ `
  mutation CompanyLocationTaxSettingsUpdate($companyLocationId: ID!, $taxRegistrationId: String, $taxExempt: Boolean) {
    companyLocationTaxSettingsUpdate(companyLocationId: $companyLocationId, taxRegistrationId: $taxRegistrationId, taxExempt: $taxExempt) {
      companyLocation { id } ${USER_ERRORS}
    }
  }
`;

export const COMPANY_ASSIGN_CONTACT_MUTATION = /* GraphQL */ `
  mutation CompanyAssignCustomerAsContact($companyId: ID!, $customerId: ID!) {
    companyAssignCustomerAsContact(companyId: $companyId, customerId: $customerId) { companyContact { id } ${USER_ERRORS} }
  }
`;

export const COMPANY_REMOVE_CONTACT_MUTATION = /* GraphQL */ `
  mutation CompanyContactRemoveFromCompany($companyContactId: ID!) {
    companyContactRemoveFromCompany(companyContactId: $companyContactId) { removedCompanyContactId ${USER_ERRORS} }
  }
`;

export const COMPANY_ASSIGN_ROLE_MUTATION = /* GraphQL */ `
  mutation CompanyContactAssignRole($companyContactId: ID!, $companyContactRoleId: ID!, $companyLocationId: ID!) {
    companyContactAssignRole(companyContactId: $companyContactId, companyContactRoleId: $companyContactRoleId, companyLocationId: $companyLocationId) {
      companyContactRoleAssignment { id } ${USER_ERRORS}
    }
  }
`;

export const COMPANY_REVOKE_ROLE_MUTATION = /* GraphQL */ `
  mutation CompanyContactRevokeRole($companyContactId: ID!, $companyContactRoleAssignmentId: ID!) {
    companyContactRevokeRole(companyContactId: $companyContactId, companyContactRoleAssignmentId: $companyContactRoleAssignmentId) {
      revokedCompanyContactRoleAssignmentId ${USER_ERRORS}
    }
  }
`;

export const COMPANY_ASSIGN_MAIN_CONTACT_MUTATION = /* GraphQL */ `
  mutation CompanyAssignMainContact($companyId: ID!, $companyContactId: ID!) {
    companyAssignMainContact(companyId: $companyId, companyContactId: $companyContactId) { company { id } ${USER_ERRORS} }
  }
`;

export const COMPANY_REVOKE_MAIN_CONTACT_MUTATION = /* GraphQL */ `
  mutation CompanyRevokeMainContact($companyId: ID!) {
    companyRevokeMainContact(companyId: $companyId) { company { id } ${USER_ERRORS} }
  }
`;

export type CompanyUserErrors = { field: string[] | null; message: string; code: string | null }[];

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

export type ShopifyCompanyAddress = {
  recipient: string | null;
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
  address1: string | null;
  address2: string | null;
  city: string | null;
  province: string | null;
  zoneCode: string | null;
  zip: string | null;
  countryCode: string | null;
  phone: string | null;
};

export type ShopifyCompanyLocation = {
  id: string;
  name: string;
  externalId: string | null;
  phone: string | null;
  locale: string | null;
  note: string | null;
  currency: string | null;
  createdAt: string;
  updatedAt: string;
  billingAddress: ShopifyCompanyAddress | null;
  shippingAddress: ShopifyCompanyAddress | null;
  ordersCount: { count: number } | null;
  totalSpent: { amount: string } | null;
  buyerExperienceConfiguration: { checkoutToDraft: boolean; editableShippingAddress: boolean; paymentTermsTemplate: { id: string } | null } | null;
  taxSettings: { taxRegistrationId: string | null; taxExempt: boolean } | null;
};

export type ShopifyCompany = {
  id: string;
  name: string;
  externalId: string | null;
  note: string | null;
  customerSince: string | null;
  createdAt: string;
  updatedAt: string;
  mainContact: { id: string } | null;
  ordersCount: { count: number } | null;
  totalSpent: { amount: string; currencyCode: string } | null;
};

export type ShopifyCompanyMember = {
  id: string;
  title: string | null;
  locale: string | null;
  createdAt: string;
  updatedAt: string;
  customer: { id: string };
  roleAssignments: { pageInfo: { hasNextPage: boolean }; nodes: { id: string; role: { id: string; name: string }; companyLocation: { id: string } }[] };
};

/** Empresa con sus sucursales y contactos (consulta de empresas). */
export type ShopifyCompanyWithLocations = ShopifyCompany & {
  locations: { pageInfo: { hasNextPage: boolean }; nodes: ShopifyCompanyLocation[] };
  contacts: { pageInfo: { hasNextPage: boolean }; nodes: ShopifyCompanyMember[] };
};

export type ShopifyCompanyContact = {
  id: string;
  title: string | null;
  locale: string | null;
  createdAt: string;
  updatedAt: string;
  company: ShopifyCompany;
  roleAssignments: { pageInfo: { hasNextPage: boolean }; nodes: { id: string; role: { id: string; name: string }; companyLocation: ShopifyCompanyLocation }[] };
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
  createdAt: string;
  updatedAt: string;
  defaultEmailAddress: { emailAddress: string; marketingState: string; marketingOptInLevel: string | null; marketingUpdatedAt: string | null } | null;
  defaultPhoneNumber: { phoneNumber: string; smsMarketingConsent: { state: string; optInLevel: string | null; collectedFrom: string | null; updatedAt: string | null } | null } | null;
  defaultAddress: { id: string } | null;
  addressesV2: { nodes: ShopifyAddress[] };
  /** Solo si se pidió (tienda con B2B). */
  companyContactProfiles?: ShopifyCompanyContact[];
  /** Solo si se pidió (permiso read_store_credit_accounts). */
  storeCreditAccounts?: { nodes: { id: string; createdAt: string; balance: { amount: string; currencyCode: string } }[] };
};
