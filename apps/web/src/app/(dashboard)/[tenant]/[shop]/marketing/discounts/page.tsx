import { discountsQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getDiscountsPage } from '@/features/discounts/api/discounts.server';
import DiscountsTable from '@/features/discounts/components/DiscountsTable';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam, readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Descuentos' };

type Props = PageProps<'/[tenant]/[shop]/marketing/discounts'>;

export default function DiscountsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={7} rows={5} />}>
      <DiscountsSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function DiscountsSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'marketing:read')) {
    return <Alert severity="info">Tu rol no permite ver los descuentos.</Alert>;
  }
  const query = discountsQuerySchema.parse({ ...readTableQuery(search), status: firstParam(search, 'status'), shop: shop === 'all' ? undefined : shop });
  const [page, shops] = await Promise.all([getDiscountsPage(tenant, query), getShopOptions(tenant)]);
  const current = shops.find((s) => s.handle === shop);

  return (
    <DiscountsTable
      tenant={tenant}
      basePath={`/${tenant}/${shop}/marketing/discounts`}
      page={page}
      status={query.status}
      shopName={current?.name ?? null}
      searchQuery={query.q}
      canWrite={can(membership, 'marketing:write')}
      canCreate={current ? current.connected : shops.some((s) => s.connected)}
    />
  );
}
