import { segmentsQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { getSegmentsPage } from '@/features/segments/api/segments.server';
import SegmentsTable from '@/features/segments/components/SegmentsTable';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam, readTableQuery } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Segmentos' };

type Props = PageProps<'/[tenant]/[shop]/customers/segments'>;

export default function SegmentsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" filters={1} columns={4} rows={5} />}>
      <SegmentsSection params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function SegmentsSection({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }
  const query = segmentsQuerySchema.parse({ ...readTableQuery(search), sort: firstParam(search, 'sort'), shop: shop === 'all' ? undefined : shop });
  const [page, shops] = await Promise.all([getSegmentsPage(tenant, query), getShopOptions(tenant)]);

  return (
    <SegmentsTable
      tenant={tenant}
      basePath={`/${tenant}/${shop}/customers/segments`}
      page={page}
      sort={query.sort}
      shopName={shops.find((s) => s.handle === shop)?.name ?? null}
      searchQuery={query.q}
      canWrite={can(membership, 'customers:write')}
    />
  );
}
