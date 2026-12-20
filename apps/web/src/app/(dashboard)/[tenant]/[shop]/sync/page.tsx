import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ListPageSkeleton } from '@/components/skeletons';
import { getSyncOverview } from '@/features/sync/api/sync.server';
import SyncDashboard from '@/features/sync/components/SyncDashboard';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Sincronización' };

type Props = PageProps<'/[tenant]/[shop]/sync'>;

export default function SyncPage({ params }: Props) {
  return (
    <Suspense fallback={<ListPageSkeleton title="h5" columns={6} rows={6} />}>
      <SyncSection params={params} />
    </Suspense>
  );
}

async function SyncSection({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  const shopHandle = shop === 'all' ? undefined : shop;
  const overview = await getSyncOverview(tenant, shopHandle);
  return <SyncDashboard tenant={tenant} shopPath={`/${tenant}/${shop}`} shopHandle={shopHandle} overview={overview} permissions={membership.permissions} />;
}
