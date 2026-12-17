import { BadGatewayException, BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { CompaniesRepository, CustomersRepository } from '../../customers/index.js';
import type { ShopifyConnectionService } from '../shopify-connection.service.js';
import { ShopifyCustomerImportService } from './shopify-customer-import.service.js';

const emptyPage = { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] };

function setup(scopes: string[], probe: () => Promise<unknown>) {
  const graphql = vi.fn(async (_t: number, _s: number, query: string, _variables?: Record<string, unknown>) => {
    if (query.includes('B2bProbe')) return probe();
    return { customers: emptyPage, companies: emptyPage };
  });
  const customers = {
    shop: vi.fn().mockResolvedValue({ id: 1, scopes }),
    customersImportKey: vi.fn().mockResolvedValue(null),
    transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn({})),
    removeMissing: vi.fn(),
    markCustomersImported: vi.fn(),
  };
  const service = new ShopifyCustomerImportService(
    { graphql } as unknown as ShopifyConnectionService,
    customers as unknown as CustomersRepository,
    { transaction: vi.fn(), pendingGids: vi.fn().mockResolvedValue(new Set()) } as unknown as CompaniesRepository,
  );
  return { service, graphql, customers };
}

describe('ShopifyCustomerImportService', () => {
  it('tienda sin B2B (Shopify niega las empresas): importa los clientes sin pedirlas', async () => {
    const { service, graphql, customers } = setup(['write_customers'], () => Promise.reject(new BadRequestException('Access denied for companies field')));
    expect(await service.importCustomers(1, 1)).toEqual({ total: 0, created: 0, updated: 0 });
    const customersQuery = graphql.mock.calls.find(([, , q]) => q.includes('ImportCustomers'))!;
    expect(customersQuery[2]).not.toContain('companyContactProfiles');
    expect(customersQuery[2]).not.toContain('storeCreditAccounts');
    expect(customersQuery[3]).toMatchObject({ first: 25 });
    expect(graphql.mock.calls.some(([, , q]) => q.includes('ImportCompanies'))).toBe(false);
    expect(customers.markCustomersImported).toHaveBeenCalledWith(1, 1, 'v4');
  });

  it('con B2B y permiso de crédito: los pide (de a 5) y la carga queda marcada con lo que trajo', async () => {
    const { service, graphql, customers } = setup(['write_customers', 'read_store_credit_accounts'], () => Promise.resolve({ companies: emptyPage }));
    await service.importCustomers(1, 1);
    const customersQuery = graphql.mock.calls.find(([, , q]) => q.includes('ImportCustomers'))!;
    expect(customersQuery[2]).toContain('companyContactProfiles');
    expect(customersQuery[2]).toContain('storeCreditAccounts');
    expect(customersQuery[3]).toMatchObject({ first: 5 });
    expect(customers.markCustomersImported).toHaveBeenCalledWith(1, 1, 'v4+b2b+credit');
  });

  it('se agregó un permiso: aunque se pida solo lo nuevo, se traen todos de nuevo', async () => {
    const { service, graphql, customers } = setup(['write_customers', 'read_store_credit_accounts'], () => Promise.reject(new BadRequestException('no b2b')));
    customers.customersImportKey.mockResolvedValue('v4');
    await service.importCustomers(1, 1, new Date('2026-12-01'));
    expect(graphql.mock.calls.find(([, , q]) => q.includes('ImportCustomers'))![3]).toMatchObject({ query: null });
    expect(customers.markCustomersImported).toHaveBeenCalledWith(1, 1, 'v4+credit');
  });

  it('Shopify caído al revisar B2B: falla como el resto (no se toma como "sin B2B")', async () => {
    const { service } = setup(['write_customers'], () => Promise.reject(new BadGatewayException('Shopify no responde')));
    await expect(service.importCustomers(1, 1)).rejects.toBeInstanceOf(BadGatewayException);
  });
});
