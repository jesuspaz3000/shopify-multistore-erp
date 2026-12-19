import { draftOrdersQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getDraftOrdersPage } from '@/features/orders/api/orders.server';
import DraftsTable from '@/features/orders/components/DraftsTable';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam, readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Borradores' };

type Props = PageProps<'/[tenant]/[shop]/orders/drafts'>;

export default function DraftsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={6} rows={5} />}>
      <DraftsSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function DraftsSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'orders:read')) {
    return <Alert severity="info">Tu rol no permite ver los pedidos.</Alert>;
  }
  const shopHandle = shop === 'all' ? undefined : shop;
  const query = draftOrdersQuerySchema.parse({ ...readTableQuery(search), tab: firstParam(search, 'tab'), shop: shopHandle });
  const [page, shops] = await Promise.all([getDraftOrdersPage(tenant, query), getShopOptions(tenant)]);
  const current = shops.find((s) => s.handle === shop);

  return (
    <DraftsTable
      tenant={tenant}
      ordersPath={`/${tenant}/${shop}/orders`}
      page={page}
      tab={query.tab}
      shopHandle={shopHandle}
      shopName={current?.name ?? null}
      searchQuery={query.q}
      canCreate={can(membership, 'orders:write') && (current ? current.connected : shops.some((s) => s.connected))}
    />
  );
}
