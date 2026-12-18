import { type LiveView as LiveData, liveQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import { getLive } from '@/features/reports/api/analytics.server';
import LiveView from '@/features/reports/components/LiveView';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Vista en tiempo real' };

type Props = PageProps<'/[tenant]/[shop]/reports/live'>;

export default function LiveViewPage({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Live params={params} />
    </Suspense>
  );
}

async function Live({ params }: Pick<Props, 'params'>) {
  const [{ tenant, shop }, me] = await Promise.all([params, getMe()]);
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'reports:read')) return <Alert severity="info">Tu rol no permite ver los informes.</Alert>;
  const query = liveQuerySchema.parse({ shop: shop === 'all' ? undefined : shop });
  let data: LiveData;
  try {
    data = await getLive(tenant, query);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    if (error instanceof ApiError) return <Alert severity="error">No se pudo leer la vista en tiempo real de Shopify: {error.message}</Alert>;
    throw error;
  }
  return <LiveView initial={data} tenant={tenant} shop={query.shop} settingsHref={`/${tenant}/settings/shops`} />;
}
