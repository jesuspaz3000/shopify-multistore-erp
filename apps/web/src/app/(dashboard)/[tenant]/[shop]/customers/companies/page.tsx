import { companiesQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getCompaniesPage } from '@/features/companies/api/companies.server';
import CompaniesTable from '@/features/companies/components/CompaniesTable';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam, readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Empresas' };

type Props = PageProps<'/[tenant]/[shop]/customers/companies'>;

export default function CompaniesPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={6} rows={5} />}>
      <CompaniesSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CompaniesSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }
  const query = companiesQuerySchema.parse({ ...readTableQuery(search), sort: firstParam(search, 'sort'), shop: shop === 'all' ? undefined : shop });
  const [page, shops] = await Promise.all([getCompaniesPage(tenant, query), getShopOptions(tenant)]);

  return (
    <CompaniesTable
      tenant={tenant}
      basePath={`/${tenant}/${shop}/customers/companies`}
      page={page}
      sort={query.sort}
      shopName={shops.find((s) => s.handle === shop)?.name ?? null}
      searchQuery={query.q}
      canWrite={can(membership, 'customers:write')}
    />
  );
}
