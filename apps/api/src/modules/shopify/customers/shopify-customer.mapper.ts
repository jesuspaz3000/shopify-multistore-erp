import { CUSTOMER_STATES, type CustomerState, EMAIL_MARKETING_STATES, type EmailMarketingState, SMS_MARKETING_STATES, type SmsMarketingState } from '@erp/contracts';
import type {
  CompanyContactSnapshot,
  CompanyLocationSnapshot,
  CompanyMemberSnapshot,
  CompanySnapshot,
  CustomerForShopify,
  CustomerSnapshot,
  StoreCreditSnapshot,
} from '../../customers/index.js';
import type {
  ShopifyAddress,
  ShopifyCompany,
  ShopifyCompanyAddress,
  ShopifyCompanyLocation,
  ShopifyCompanyWithLocations,
  ShopifyCustomer,
} from './shopify-customer.queries.js';

/** Recorta a lo que cabe en la columna (Shopify permite textos más largos en algunos campos). */
const cut = (value: string | null | undefined, max: number) => (value ? value.slice(0, max) : null);
const date = (value: string | null | undefined) => (value ? new Date(value) : null);
const oneOf = <T extends string>(list: readonly T[], value: string | null | undefined, fallback: T): T => (list.includes(value as T) ? (value as T) : fallback);

/** Cliente de Shopify -> datos del ERP. Los campos protegidos que la app no puede leer llegan en null. */
export function toCustomerSnapshot(node: ShopifyCustomer): CustomerSnapshot {
  const email = node.defaultEmailAddress;
  const phone = node.defaultPhoneNumber;
  const sms = phone?.smsMarketingConsent;
  return {
    gid: node.id,
    legacyId: Number(node.legacyResourceId) || null,
    values: {
      firstName: cut(node.firstName, 100),
      lastName: cut(node.lastName, 100),
      email: cut(email?.emailAddress?.toLowerCase(), 255),
      phone: cut(phone?.phoneNumber, 50),
      displayName: cut(node.displayName, 255) || 'Cliente sin nombre',
      locale: cut(node.locale, 20),
      state: oneOf<CustomerState>(CUSTOMER_STATES, node.state, 'DISABLED'),
      verifiedEmail: node.verifiedEmail,
      taxExempt: node.taxExempt,
      taxExemptions: node.taxExemptions.length ? node.taxExemptions : null,
      tags: node.tags,
      note: node.note || null,
      numberOfOrders: Number(node.numberOfOrders) || 0,
      amountSpent: node.amountSpent.amount,
      amountSpentCurrency: node.amountSpent.currencyCode,
    },
    createdAt: new Date(node.createdAt),
    updatedAt: new Date(node.updatedAt),
    emailConsent: email
      ? {
          state: oneOf<EmailMarketingState>(EMAIL_MARKETING_STATES, email.marketingState, 'NOT_SUBSCRIBED'),
          optInLevel: email.marketingOptInLevel,
          updatedAt: date(email.marketingUpdatedAt),
        }
      : null,
    smsConsent: sms
      ? {
          // Shopify dice NEVER_SUBSCRIBED; el modelado usa NOT_SUBSCRIBED.
          state: oneOf<SmsMarketingState>(SMS_MARKETING_STATES, sms.state === 'NEVER_SUBSCRIBED' ? 'NOT_SUBSCRIBED' : sms.state, 'NOT_SUBSCRIBED'),
          optInLevel: sms.optInLevel,
          collectedFrom: sms.collectedFrom,
          updatedAt: date(sms.updatedAt),
        }
      : null,
    addresses: node.addressesV2.nodes.map(toAddressValues),
    defaultAddressGid: node.defaultAddress?.id ?? null,
  };
}

function toAddressValues(a: ShopifyAddress) {
  return {
    shopifyGid: a.id,
    firstName: cut(a.firstName, 100),
    lastName: cut(a.lastName, 100),
    company: cut(a.company, 255),
    address1: cut(a.address1, 255),
    address2: cut(a.address2, 255),
    city: cut(a.city, 100),
    province: cut(a.province, 100),
    provinceCode: cut(a.provinceCode, 10),
    country: cut(a.country, 100),
    countryCode: cut(a.countryCodeV2, 2),
    zip: cut(a.zip, 20),
    phone: cut(a.phone, 50),
  };
}

/** Datos del cliente para customerCreate / customerUpdate (null en email o teléfono = se quitan en Shopify). */
export function toCustomerInput({ row }: CustomerForShopify) {
  return {
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phone: row.phone,
    note: row.note,
    tags: row.tags,
    taxExempt: row.taxExempt,
    ...(row.locale ? { locale: row.locale } : {}),
  };
}

/** Dirección del ERP -> MailingAddressInput (la región solo va si tiene código: Shopify no acepta el nombre). */
export function toAddressInput(a: CustomerForShopify['addresses'][number]) {
  return {
    firstName: a.firstName,
    lastName: a.lastName,
    company: a.company,
    address1: a.address1,
    address2: a.address2,
    city: a.city,
    countryCode: a.countryCode,
    zip: a.zip,
    phone: a.phone,
    ...(a.provinceCode ? { provinceCode: a.provinceCode } : {}),
  };
}

/** Suscripciones al crear (Shopify solo las acepta si hay email / teléfono). */
export function consentInputs(customer: CustomerForShopify) {
  const level = 'SINGLE_OPT_IN';
  return {
    ...(customer.row.email
      ? { emailMarketingConsent: { marketingState: customer.emailMarketing ? 'SUBSCRIBED' : 'NOT_SUBSCRIBED', marketingOptInLevel: level } }
      : {}),
    ...(customer.row.phone ? { smsMarketingConsent: { marketingState: customer.smsMarketing ? 'SUBSCRIBED' : 'NOT_SUBSCRIBED', marketingOptInLevel: level } } : {}),
  };
}

// ---------- B2B y crédito en tienda (solo lectura) ----------

export function toCompanySnapshot(c: ShopifyCompany): CompanySnapshot {
  return {
    gid: c.id,
    name: cut(c.name, 255) ?? '',
    externalId: cut(c.externalId, 100),
    note: c.note || null,
    customerSince: date(c.customerSince),
    mainContactGid: c.mainContact?.id ?? null,
    ordersCount: c.ordersCount?.count ?? 0,
    totalSpent: c.totalSpent?.amount ?? '0',
    currencyCode: cut(c.totalSpent?.currencyCode ?? null, 3),
    createdAt: new Date(c.createdAt),
    updatedAt: new Date(c.updatedAt),
  };
}

const toCompanyAddress = (a: ShopifyCompanyAddress | null) =>
  a
    ? {
        recipient: a.recipient,
        firstName: a.firstName,
        lastName: a.lastName,
        companyName: a.companyName,
        address1: a.address1,
        address2: a.address2,
        city: a.city,
        province: a.province,
        zoneCode: a.zoneCode,
        zip: a.zip,
        countryCode: a.countryCode,
        phone: a.phone,
      }
    : null;

export function toLocationSnapshot(l: ShopifyCompanyLocation): CompanyLocationSnapshot {
  return {
    gid: l.id,
    name: cut(l.name, 255) ?? '',
    externalId: cut(l.externalId, 100),
    phone: cut(l.phone, 50),
    locale: cut(l.locale, 20),
    currencyCode: cut(l.currency, 3),
    note: l.note || null,
    billingAddress: toCompanyAddress(l.billingAddress),
    shippingAddress: toCompanyAddress(l.shippingAddress),
    paymentTermsTemplateGid: l.buyerExperienceConfiguration?.paymentTermsTemplate?.id ?? null,
    checkoutToDraft: l.buyerExperienceConfiguration?.checkoutToDraft ?? false,
    editableShippingAddress: l.buyerExperienceConfiguration?.editableShippingAddress ?? false,
    taxRegistrationId: cut(l.taxSettings?.taxRegistrationId ?? null, 100),
    taxExempt: l.taxSettings?.taxExempt ?? false,
    ordersCount: l.ordersCount?.count ?? 0,
    totalSpent: l.totalSpent?.amount ?? '0',
    createdAt: new Date(l.createdAt),
    updatedAt: new Date(l.updatedAt),
  };
}

/** Contactos de una empresa (consulta de empresas). */
export function toMemberSnapshots(c: ShopifyCompanyWithLocations): CompanyMemberSnapshot[] {
  return c.contacts.nodes.map((m) => ({
    gid: m.id,
    title: cut(m.title, 255),
    locale: cut(m.locale, 20),
    customerGid: m.customer.id,
    createdAt: new Date(m.createdAt),
    updatedAt: new Date(m.updatedAt),
    roles: m.roleAssignments.nodes.map((r) => ({ gid: r.id, roleGid: r.role.id, roleName: cut(r.role.name, 100) ?? '', locationGid: r.companyLocation.id })),
    rolesComplete: !m.roleAssignments.pageInfo.hasNextPage,
  }));
}

/** Empresas del cliente; null si no se pidieron (tienda sin B2B): así no se borra nada. */
export function toContactSnapshots(node: ShopifyCustomer): CompanyContactSnapshot[] | null {
  if (!node.companyContactProfiles) return null;
  return node.companyContactProfiles.map((p) => ({
    gid: p.id,
    title: cut(p.title, 255),
    locale: cut(p.locale, 20),
    createdAt: new Date(p.createdAt),
    updatedAt: new Date(p.updatedAt),
    company: toCompanySnapshot(p.company),
    roles: p.roleAssignments.nodes.map((r) => ({
      gid: r.id,
      roleGid: r.role.id,
      roleName: cut(r.role.name, 100) ?? '',
      location: toLocationSnapshot(r.companyLocation),
    })),
    rolesComplete: !p.roleAssignments.pageInfo.hasNextPage,
  }));
}

/** Crédito en tienda; null si no se pidió (falta el permiso). */
export function toCreditSnapshots(node: ShopifyCustomer): StoreCreditSnapshot[] | null {
  if (!node.storeCreditAccounts) return null;
  return node.storeCreditAccounts.nodes.map((a) => ({
    gid: a.id,
    balance: a.balance.amount,
    currencyCode: a.balance.currencyCode,
    createdAt: new Date(a.createdAt),
  }));
}
