import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { COMPANY_ROLE_ORDERING } from '@erp/contracts';
import type { Env } from '../../../config/env.schema.js';
import { CompaniesRepository, type CompanyLocationRow, type CompanyTree } from '../../customers/index.js';
import type { CompanyAddressData } from '../../customers/companies.schema.js';
import {
  COMPANY_ASSIGN_CONTACT_MUTATION,
  COMPANY_ASSIGN_MAIN_CONTACT_MUTATION,
  COMPANY_ASSIGN_ROLE_MUTATION,
  COMPANY_CREATE_MUTATION,
  COMPANY_DELETE_MUTATION,
  COMPANY_LOCATION_ASSIGN_ADDRESS_MUTATION,
  COMPANY_LOCATION_CREATE_MUTATION,
  COMPANY_LOCATION_DELETE_MUTATION,
  COMPANY_LOCATION_TAX_MUTATION,
  COMPANY_LOCATION_UPDATE_MUTATION,
  COMPANY_REMOVE_CONTACT_MUTATION,
  COMPANY_REVOKE_MAIN_CONTACT_MUTATION,
  COMPANY_REVOKE_ROLE_MUTATION,
  COMPANY_ROLES_QUERY,
  COMPANY_UPDATE_MUTATION,
  type CompanyUserErrors,
} from '../customers/shopify-customer.queries.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { type CompanyPushRow, ShopifyCompanyPushRepository } from './shopify-company-push.repository.js';

/** Shopify rechazó la empresa (datos no válidos...): no se reintenta solo. */
class ShopifyCompanyRejected extends Error {}
/** Falta algo que llega después (un cliente que aún no se envió a la tienda): se reintenta. */
class ShopifyCompanyWaiting extends Error {}

const BATCH = 10;
const MAX_ATTEMPTS = 6;
const GONE = /not exist|not found|no existe|does not belong/i;

type Payload = { userErrors: CompanyUserErrors };

const check = (r: Payload, what: string) => {
  if (r.userErrors.length > 0) throw new ShopifyCompanyRejected(`${what}: ${r.userErrors.map((e) => e.message).join('; ')}`);
};
/** Quitar algo que ya no estaba en Shopify no es un error. */
const checkRemoval = (r: Payload, what: string) => {
  if (!r.userErrors.every((e) => GONE.test(e.message))) check(r, what);
};

const addressInput = (a: CompanyAddressData) => ({
  address1: a.address1,
  address2: a.address2,
  city: a.city,
  zip: a.zip,
  recipient: a.recipient,
  firstName: a.firstName,
  lastName: a.lastName,
  phone: a.phone,
  zoneCode: a.zoneCode,
  countryCode: a.countryCode,
});

const sameAddress = (a: CompanyAddressData | null, b: CompanyAddressData | null) => JSON.stringify(a) === JSON.stringify(b);

const buyerExperience = (l: CompanyLocationRow) => ({
  checkoutToDraft: l.checkoutToDraft,
  editableShippingAddress: l.editableShippingAddress,
  paymentTermsTemplateId: l.paymentTermsTemplateGid,
});

/** Sucursal nueva (CompanyLocationInput): todo en una sola llamada. */
function locationCreateInput(l: CompanyLocationRow) {
  const same = sameAddress(l.shippingAddress, l.billingAddress);
  return {
    name: l.name,
    phone: l.phone,
    externalId: l.externalId,
    note: l.note,
    buyerExperienceConfiguration: buyerExperience(l),
    ...(l.shippingAddress?.address1 ? { shippingAddress: addressInput(l.shippingAddress), billingSameAsShipping: same } : {}),
    ...(!same && l.billingAddress?.address1 ? { billingAddress: addressInput(l.billingAddress) } : {}),
    taxRegistrationId: l.taxRegistrationId,
    taxExempt: l.taxExempt,
  };
}

/**
 * Envía a Shopify las empresas creadas, cambiadas o eliminadas en el ERP (cola shopify_company_pushes): la empresa,
 * sus sucursales (datos, direcciones, pago e impuestos), los clientes como contactos, sus permisos y el contacto
 * principal. Se envía el estado actual; lo quitado en el ERP se quita en la tienda.
 */
@Injectable()
export class ShopifyCompanyPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifyCompanyPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: ShopifyCompanyPushRepository,
    private readonly companies: CompaniesRepository,
    private readonly connection: ShopifyConnectionService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  onApplicationBootstrap() {
    const every = this.config.get('SHOPIFY_STOCK_PUSH_INTERVAL_MS', { infer: true });
    if (every > 0) {
      this.timer = setInterval(() => void this.processDue(), every);
      this.timer.unref();
    }
  }

  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async processDue(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (;;) {
        const rows = await this.repo.claimDue(BATCH);
        for (const row of rows) await this.push(row);
        processed += rows.length;
        if (rows.length < BATCH) break;
      }
    } catch (error) {
      this.logger.error('Falló el envío de empresas a Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async push(row: CompanyPushRow): Promise<void> {
    try {
      const tree = await this.companies.tree(row.companyId);
      if (!tree) return await this.repo.markSkipped(row, 'La empresa ya no existe en el ERP');
      if (tree.company.deletedAt) {
        if (tree.company.shopifyGid) {
          const { companyDelete: r } = await this.graphql<{ companyDelete: Payload }>(row, COMPANY_DELETE_MUTATION, { id: tree.company.shopifyGid });
          checkRemoval(r, 'Eliminar la empresa');
        }
        await this.companies.purge('company', tree.company.id);
        return await this.repo.markDone(row);
      }
      await this.send(row, tree);
      await this.repo.markDone(row);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido';
      const rejected = error instanceof ShopifyCompanyRejected;
      if (!(error instanceof HttpException) && !rejected && !(error instanceof ShopifyCompanyWaiting)) {
        this.logger.error(`Envío de la empresa ${row.companyId} falló`, error instanceof Error ? error.stack : error);
      }
      await this.repo.markFailed(row, message, MAX_ATTEMPTS, rejected);
    }
  }

  /** Orden: empresa, sucursales, contactos nuevos, permisos, contacto principal y, al final, lo quitado. */
  private async send(row: CompanyPushRow, { company, locations, contacts, roles }: CompanyTree): Promise<void> {
    const live = locations.filter((l) => !l.deletedAt);
    const created = new Set<number>();
    let companyGid = company.shopifyGid;
    if (!companyGid) {
      const first = live[0];
      const { companyCreate: r } = await this.graphql<{ companyCreate: Payload & { company: { id: string; locations: { nodes: { id: string }[] } } | null } }>(
        row,
        COMPANY_CREATE_MUTATION,
        { input: { company: { name: company.name, note: company.note, externalId: company.externalId }, ...(first ? { companyLocation: locationCreateInput(first) } : {}) } },
      );
      check(r, 'Crear la empresa');
      companyGid = r.company!.id;
      await this.companies.link('company', company.id, companyGid);
      const firstGid = r.company!.locations.nodes[0]?.id;
      if (first && firstGid) {
        await this.companies.link('location', first.id, firstGid);
        first.shopifyGid = firstGid;
        created.add(first.id);
      }
    } else {
      const { companyUpdate: r } = await this.graphql<{ companyUpdate: Payload }>(row, COMPANY_UPDATE_MUTATION, {
        companyId: companyGid,
        input: { name: company.name, note: company.note, externalId: company.externalId },
      });
      check(r, 'Guardar la empresa');
    }

    for (const l of live) {
      if (!l.shopifyGid) {
        const { companyLocationCreate: r } = await this.graphql<{ companyLocationCreate: Payload & { companyLocation: { id: string } | null } }>(
          row,
          COMPANY_LOCATION_CREATE_MUTATION,
          { companyId: companyGid, input: locationCreateInput(l) },
        );
        check(r, `Crear la sucursal ${l.name}`);
        l.shopifyGid = r.companyLocation!.id;
        await this.companies.link('location', l.id, l.shopifyGid);
        created.add(l.id);
      } else if (!created.has(l.id)) {
        await this.updateLocation(row, l);
      }
    }

    const contactById = new Map(contacts.map((c) => [c.id, c]));
    for (const c of contacts) {
      if (c.deletedAt || c.shopifyGid) continue;
      if (!c.customerGid) throw new ShopifyCompanyWaiting(`El cliente ${c.customerName} aún no está en Shopify: se enviará cuando llegue`);
      const { companyAssignCustomerAsContact: r } = await this.graphql<{ companyAssignCustomerAsContact: Payload & { companyContact: { id: string } | null } }>(
        row,
        COMPANY_ASSIGN_CONTACT_MUTATION,
        { companyId: companyGid, customerId: c.customerGid },
      );
      check(r, `Agregar a ${c.customerName}`);
      c.shopifyGid = r.companyContact!.id;
      await this.companies.link('contact', c.id, c.shopifyGid);
    }

    const locationById = new Map(locations.map((l) => [l.id, l]));
    let roleIds: Map<string, string> | undefined;
    for (const role of roles) {
      const contact = contactById.get(role.contactId);
      const location = locationById.get(role.locationId);
      // Al quitar el contacto o la sucursal, Shopify quita sus permisos.
      if (!contact || !location || contact.deletedAt || location.deletedAt) continue;
      if (role.deletedAt) {
        if (role.shopifyGid && contact.shopifyGid) {
          const { companyContactRevokeRole: r } = await this.graphql<{ companyContactRevokeRole: Payload }>(row, COMPANY_REVOKE_ROLE_MUTATION, {
            companyContactId: contact.shopifyGid,
            companyContactRoleAssignmentId: role.shopifyGid,
          });
          checkRemoval(r, `Quitar el permiso de ${contact.customerName}`);
        }
        await this.companies.purge('role', role.id);
        continue;
      }
      if (role.shopifyGid) continue;
      roleIds ??= await this.roleIds(row, companyGid);
      const roleGid = roleIds.get(role.roleName) ?? roleIds.get(COMPANY_ROLE_ORDERING);
      if (!roleGid) throw new ShopifyCompanyRejected('La empresa no tiene el rol "Ordering only" en Shopify');
      const { companyContactAssignRole: r } = await this.graphql<{ companyContactAssignRole: Payload & { companyContactRoleAssignment: { id: string } | null } }>(
        row,
        COMPANY_ASSIGN_ROLE_MUTATION,
        { companyContactId: contact.shopifyGid, companyContactRoleId: roleGid, companyLocationId: location.shopifyGid },
      );
      check(r, `Dar permiso a ${contact.customerName} en ${location.name}`);
      await this.companies.linkRole(role.id, r.companyContactRoleAssignment!.id, roleGid);
    }

    const main = company.mainContactId ? contactById.get(company.mainContactId) : undefined;
    if (main?.shopifyGid && !main.deletedAt) {
      if (main.shopifyGid !== company.mainContactGid) {
        const { companyAssignMainContact: r } = await this.graphql<{ companyAssignMainContact: Payload }>(row, COMPANY_ASSIGN_MAIN_CONTACT_MUTATION, {
          companyId: companyGid,
          companyContactId: main.shopifyGid,
        });
        check(r, `Elegir a ${main.customerName} como contacto principal`);
        await this.companies.setMainContactGid(company.id, main.shopifyGid);
      }
    } else if (company.mainContactGid) {
      const { companyRevokeMainContact: r } = await this.graphql<{ companyRevokeMainContact: Payload }>(row, COMPANY_REVOKE_MAIN_CONTACT_MUTATION, { companyId: companyGid });
      checkRemoval(r, 'Quitar el contacto principal');
      await this.companies.setMainContactGid(company.id, null);
    }

    for (const c of contacts) {
      if (!c.deletedAt) continue;
      if (c.shopifyGid) {
        const { companyContactRemoveFromCompany: r } = await this.graphql<{ companyContactRemoveFromCompany: Payload }>(row, COMPANY_REMOVE_CONTACT_MUTATION, {
          companyContactId: c.shopifyGid,
        });
        checkRemoval(r, `Quitar a ${c.customerName}`);
      }
      await this.companies.purge('contact', c.id);
    }
    for (const l of locations) {
      if (!l.deletedAt) continue;
      if (l.shopifyGid) {
        const { companyLocationDelete: r } = await this.graphql<{ companyLocationDelete: Payload }>(row, COMPANY_LOCATION_DELETE_MUTATION, { companyLocationId: l.shopifyGid });
        checkRemoval(r, `Eliminar la sucursal ${l.name}`);
      }
      await this.companies.purge('location', l.id);
    }
  }

  /** Sucursal ya en Shopify: datos y pago, direcciones e impuestos (tres mutaciones distintas en Shopify). */
  private async updateLocation(row: CompanyPushRow, l: CompanyLocationRow): Promise<void> {
    const { companyLocationUpdate: r } = await this.graphql<{ companyLocationUpdate: Payload }>(row, COMPANY_LOCATION_UPDATE_MUTATION, {
      companyLocationId: l.shopifyGid,
      input: { name: l.name, phone: l.phone, externalId: l.externalId, note: l.note, buyerExperienceConfiguration: buyerExperience(l) },
    });
    check(r, `Guardar la sucursal ${l.name}`);
    const same = sameAddress(l.shippingAddress, l.billingAddress);
    const assign = async (address: CompanyAddressData, addressTypes: string[]) => {
      const { companyLocationAssignAddress: a } = await this.graphql<{ companyLocationAssignAddress: Payload }>(row, COMPANY_LOCATION_ASSIGN_ADDRESS_MUTATION, {
        locationId: l.shopifyGid,
        address: addressInput(address),
        addressTypes,
      });
      check(a, `Guardar la dirección de ${l.name}`);
    };
    if (l.shippingAddress?.address1) await assign(l.shippingAddress, same ? ['SHIPPING', 'BILLING'] : ['SHIPPING']);
    if (!same && l.billingAddress?.address1) await assign(l.billingAddress, ['BILLING']);
    const { companyLocationTaxSettingsUpdate: t } = await this.graphql<{ companyLocationTaxSettingsUpdate: Payload }>(row, COMPANY_LOCATION_TAX_MUTATION, {
      companyLocationId: l.shopifyGid,
      taxRegistrationId: l.taxRegistrationId,
      taxExempt: l.taxExempt,
    });
    check(t, `Guardar los impuestos de ${l.name}`);
  }

  private async roleIds(row: CompanyPushRow, companyGid: string): Promise<Map<string, string>> {
    const { company } = await this.graphql<{ company: { contactRoles: { nodes: { id: string; name: string }[] } } | null }>(row, COMPANY_ROLES_QUERY, { id: companyGid });
    return new Map((company?.contactRoles.nodes ?? []).map((r) => [r.name, r.id]));
  }

  private graphql<T>(row: CompanyPushRow, query: string, variables: Record<string, unknown>): Promise<T> {
    return this.connection.graphql<T>(row.tenantId, row.shopId, query, variables);
  }
}
