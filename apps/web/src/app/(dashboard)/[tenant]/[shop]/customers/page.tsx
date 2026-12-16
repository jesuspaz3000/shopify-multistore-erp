import { customersQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getCustomersPage } from '@/features/customers/api/customers.server';
import CustomersTable from '@/features/customers/components/CustomersTable';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Clientes' };

type Props = PageProps<'/[tenant]/[shop]/customers'>;

export default function CustomersPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={5} rows={6} />}>
      <CustomersSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CustomersSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }

  // Una tienda elegida arriba: solo sus clientes. "Todas las tiendas": todos (y los del ERP).
  const query = customersQuerySchema.parse({ ...readTableQuery(search), shop: shop === 'all' ? undefined : shop });
  const [page, shops] = await Promise.all([getCustomersPage(tenant, query), getShopOptions(tenant)]);
  const inView = shops.filter((s) => s.connected && (shop === 'all' || s.handle === shop));

  return (
    <CustomersTable
      tenant={tenant}
      basePath={`/${tenant}/${shop}/customers`}
      page={page}
      shopName={shops.find((s) => s.handle === shop)?.name ?? null}
      searchQuery={query.q}
      canWrite={can(membership, 'customers:write')}
      syncShops={can(membership, 'catalog:write') ? inView : []}
      missingCustomerScopes={inView.filter((s) => !s.customersAccess).map((s) => s.name)}
    />
  );
}
