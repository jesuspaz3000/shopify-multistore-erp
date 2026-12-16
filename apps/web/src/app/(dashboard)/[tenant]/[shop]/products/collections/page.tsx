import { collectionsQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getCollectionsPage } from '@/features/collections/api/collections.server';
import CollectionsTable from '@/features/collections/components/CollectionsTable';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam, readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Colecciones' };

type Props = PageProps<'/[tenant]/[shop]/products/collections'>;

export default function CollectionsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={4} rows={6} />}>
      <CollectionsSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CollectionsSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'catalog:read')) {
    return <Alert severity="info">Tu rol no permite ver el catálogo de productos.</Alert>;
  }

  const query = collectionsQuerySchema.parse({
    ...readTableQuery(search),
    type: firstParam(search, 'type'),
    shop: shop === 'all' ? undefined : shop,
  });
  const [page, shops] = await Promise.all([getCollectionsPage(tenant, query), getShopOptions(tenant)]);

  return (
    <CollectionsTable
      tenant={tenant}
      basePath={`/${tenant}/${shop}/products/collections`}
      page={page}
      shopName={shops.find((s) => s.handle === shop)?.name ?? null}
      searchQuery={query.q}
      type={query.type}
      canWrite={can(membership, 'catalog:write')}
      syncShops={can(membership, 'catalog:write') ? shops.filter((s) => s.connected && (shop === 'all' || s.handle === shop)) : []}
    />
  );
}
