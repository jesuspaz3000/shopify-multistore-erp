import { ordersQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getOrderMetrics, getOrdersPage } from '@/features/orders/api/orders.server';
import OrdersTable from '@/features/orders/components/OrdersTable';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam, readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Pedidos' };

type Props = PageProps<'/[tenant]/[shop]/orders'>;

export default function OrdersPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={9} rows={5} />}>
      <OrdersSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function OrdersSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'orders:read')) {
    return <Alert severity="info">Tu rol no permite ver los pedidos.</Alert>;
  }
  const shopHandle = shop === 'all' ? undefined : shop;
  const query = ordersQuerySchema.parse({ ...readTableQuery(search), tab: firstParam(search, 'tab'), shop: shopHandle });
  const [page, metrics, shops] = await Promise.all([
    getOrdersPage(tenant, query),
    // Sin indicadores la lista se muestra igual.
    getOrderMetrics(tenant, shopHandle).catch(() => null),
    getShopOptions(tenant),
  ]);
  const current = shops.find((s) => s.handle === shop);

  return (
    <OrdersTable
      tenant={tenant}
      basePath={`/${tenant}/${shop}/orders`}
      page={page}
      metrics={metrics}
      tab={query.tab}
      shopHandle={shopHandle}
      shopName={current?.name ?? null}
      searchQuery={query.q}
      canCreate={can(membership, 'orders:write') && (current ? current.connected : shops.some((s) => s.connected))}
    />
  );
}
