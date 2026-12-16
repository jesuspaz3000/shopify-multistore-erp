import { HttpException, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env.schema.js';
import { type CustomerForShopify, CustomersRepository, CustomersService } from '../../customers/index.js';
import { ShopifyConnectionService } from '../shopify-connection.service.js';
import { consentInputs, toAddressInput, toCustomerInput } from './shopify-customer.mapper.js';
import {
  ADDRESS_CREATE_MUTATION,
  ADDRESS_DELETE_MUTATION,
  ADDRESS_UPDATE_MUTATION,
  CUSTOMER_CREATE_MUTATION,
  CUSTOMER_DELETE_MUTATION,
  CUSTOMER_QUERY,
  CUSTOMER_UPDATE_MUTATION,
  EMAIL_CONSENT_MUTATION,
  type ShopifyCustomer,
  SMS_CONSENT_MUTATION,
  type UserErrors,
} from './shopify-customer.queries.js';
import { type CustomerPushRow, ShopifyCustomerPushRepository } from './shopify-customer-push.repository.js';

/** Shopify rechazó el envío: se guarda su mensaje y se reintenta más tarde. */
export class ShopifyCustomerRejected extends Error {}

type Target = { tenantId: number; shopId: number };

const BATCH = 20;
const MAX_ATTEMPTS = 6;

const check = (errors: UserErrors) => {
  if (errors.length > 0) throw new ShopifyCustomerRejected(errors.map((e) => e.message).join('; '));
};

/** Envía a Shopify los clientes creados, cambiados o eliminados en el ERP (cola shopify_customer_pushes). */
@Injectable()
export class ShopifyCustomerPushService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(ShopifyCustomerPushService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly repo: ShopifyCustomerPushRepository,
    private readonly customers: CustomersService,
    private readonly customerRows: CustomersRepository,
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

  /** Procesa los envíos que tocan ahora. Devuelve cuántos procesó. */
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
      this.logger.error('Falló el envío de clientes a Shopify', error instanceof Error ? error.stack : error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async push(row: CustomerPushRow): Promise<void> {
    try {
      const customer = await this.customers.forShopify(row.tenantId, row.customerId);
      if (!customer) return await this.repo.markSkipped(row, 'El cliente ya no existe en el ERP');
      const gid = customer.row.shopifyGid;
      if (customer.row.deletedAt) {
        if (!gid) return await this.repo.markSkipped(row, 'Se eliminó antes de llegar a Shopify');
        await this.remove(row, gid);
        return await this.repo.markDone(row);
      }
      if (!gid) return await this.create(row, customer);
      await this.update(row, customer, gid);
    } catch (error) {
      // Tienda desconectada, sin permisos, Shopify caído o limitando, red, o datos que Shopify no aceptó.
      const message = error instanceof Error ? error.message : 'Error desconocido';
      if (!(error instanceof HttpException) && !(error instanceof ShopifyCustomerRejected)) {
        this.logger.error(`Envío del cliente ${row.customerId} falló`, error instanceof Error ? error.stack : error);
      }
      await this.repo.markFailed(row, message, MAX_ATTEMPTS);
    }
  }

  private async create(row: CustomerPushRow, customer: CustomerForShopify): Promise<void> {
    const { customerCreate: result } = await this.graphql<{ customerCreate: { customer: ShopifyCustomer | null; userErrors: UserErrors } }>(
      row,
      CUSTOMER_CREATE_MUTATION,
      { input: { ...toCustomerInput(customer), ...consentInputs(customer) } },
    );
    check(result.userErrors);
    const created = result.customer!;
    // Se vincula enseguida: si una dirección falla, el reintento actualiza este mismo cliente (no lo duplica).
    await this.repo.transaction((tx) =>
      this.customerRows.linkToShopify(customer.row.id, created.id, Number(created.legacyResourceId) || null, new Date(created.updatedAt), tx),
    );
    await this.syncAddresses(row, customer, created.id, []);
    await this.finish(row, customer.row.id, created.id);
  }

  private async update(row: CustomerPushRow, customer: CustomerForShopify, gid: string): Promise<void> {
    const { customer: remote } = await this.graphql<{ customer: ShopifyCustomer | null }>(row, CUSTOMER_QUERY, { id: gid });
    if (!remote) throw new ShopifyCustomerRejected('El cliente ya no existe en la tienda (se eliminó en Shopify)');
    const { customerUpdate: result } = await this.graphql<{ customerUpdate: { userErrors: UserErrors } }>(row, CUSTOMER_UPDATE_MUTATION, {
      input: { id: gid, ...toCustomerInput(customer) },
    });
    check(result.userErrors);
    await this.syncConsents(row, customer, remote);
    await this.syncAddresses(
      row,
      customer,
      gid,
      remote.addressesV2.nodes.map((a) => a.id),
    );
    await this.finish(row, customer.row.id, gid);
  }

  private async remove(row: CustomerPushRow, gid: string): Promise<void> {
    const { customerDelete: result } = await this.graphql<{ customerDelete: { deletedCustomerId: string | null; userErrors: UserErrors } }>(
      row,
      CUSTOMER_DELETE_MUTATION,
      { input: { id: gid } },
    );
    // Ya no estaba en Shopify: nada que eliminar.
    if (result.userErrors.some((e) => /not exist|not found|no existe/i.test(e.message))) return;
    check(result.userErrors);
  }

  /**
   * Deja las direcciones de la tienda como en el ERP: crea las nuevas, actualiza las vinculadas, elimina las que
   * se quitaron y marca la predeterminada. Cada dirección creada queda vinculada enseguida (un reintento no la duplica).
   */
  private async syncAddresses(row: CustomerPushRow, customer: CustomerForShopify, customerId: string, remoteIds: string[]): Promise<void> {
    const remote = new Set(remoteIds);
    const keep = new Set<string>();
    for (const address of customer.addresses) {
      const setAsDefault = address.id === customer.row.defaultAddressId;
      const input = toAddressInput(address);
      if (address.shopifyGid && remote.has(address.shopifyGid)) {
        keep.add(address.shopifyGid);
        const { customerAddressUpdate: r } = await this.graphql<{ customerAddressUpdate: { userErrors: UserErrors } }>(row, ADDRESS_UPDATE_MUTATION, {
          customerId,
          addressId: address.shopifyGid,
          address: input,
          setAsDefault,
        });
        check(r.userErrors);
      } else {
        const { customerAddressCreate: r } = await this.graphql<{ customerAddressCreate: { address: { id: string } | null; userErrors: UserErrors } }>(
          row,
          ADDRESS_CREATE_MUTATION,
          { customerId, address: input, setAsDefault },
        );
        check(r.userErrors);
        await this.customerRows.linkAddress(address.id, r.address!.id);
        keep.add(r.address!.id);
      }
    }
    for (const addressId of remoteIds) {
      if (keep.has(addressId)) continue;
      const { customerAddressDelete: r } = await this.graphql<{ customerAddressDelete: { userErrors: UserErrors } }>(row, ADDRESS_DELETE_MUTATION, {
        customerId,
        addressId,
      });
      check(r.userErrors);
    }
  }

  /** Suscripciones: solo se cambian si en el ERP se marcó o desmarcó (Shopify guarda quién y cuándo aceptó). */
  private async syncConsents(row: CustomerPushRow, customer: CustomerForShopify, remote: ShopifyCustomer): Promise<void> {
    const level = 'SINGLE_OPT_IN';
    const emailState = remote.defaultEmailAddress?.marketingState;
    if (customer.row.email && emailState && (emailState === 'SUBSCRIBED') !== customer.emailMarketing) {
      const { customerEmailMarketingConsentUpdate: r } = await this.graphql<{ customerEmailMarketingConsentUpdate: { userErrors: UserErrors } }>(
        row,
        EMAIL_CONSENT_MUTATION,
        {
          input: {
            customerId: remote.id,
            emailMarketingConsent: { marketingState: customer.emailMarketing ? 'SUBSCRIBED' : 'UNSUBSCRIBED', marketingOptInLevel: level },
          },
        },
      );
      check(r.userErrors);
    }
    const smsState = remote.defaultPhoneNumber?.smsMarketingConsent?.state;
    if (customer.row.phone && smsState && (smsState === 'SUBSCRIBED') !== customer.smsMarketing) {
      const { customerSmsMarketingConsentUpdate: r } = await this.graphql<{ customerSmsMarketingConsentUpdate: { userErrors: UserErrors } }>(
        row,
        SMS_CONSENT_MUTATION,
        {
          input: {
            customerId: remote.id,
            smsMarketingConsent: { marketingState: customer.smsMarketing ? 'SUBSCRIBED' : 'UNSUBSCRIBED', marketingOptInLevel: level },
          },
        },
      );
      check(r.userErrors);
    }
  }

  /** Enviado: guarda la fecha de Shopify (así la sincronización no lo vuelve a traer). */
  private async finish(row: CustomerPushRow, customerId: number, gid: string): Promise<void> {
    const { customer: saved } = await this.graphql<{ customer: ShopifyCustomer | null }>(row, CUSTOMER_QUERY, { id: gid });
    await this.repo.transaction(async (tx) => {
      if (saved) await this.customerRows.setShopifyUpdatedAt(customerId, new Date(saved.updatedAt), tx);
      await this.repo.markDone(row, tx);
    });
  }

  private graphql<T>(target: Target, query: string, variables: Record<string, unknown>): Promise<T> {
    return this.connection.graphql<T>(target.tenantId, target.shopId, query, variables);
  }
}
