import { type AnalyticsDashboard, analyticsQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import { getAnalytics } from '@/features/reports/api/analytics.server';
import AnalyticsDashboardView from '@/features/reports/components/AnalyticsDashboardView';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';
import { firstParam } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Informes y estadísticas' };

type Props = PageProps<'/[tenant]/[shop]/reports'>;

export default function ReportsPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Dashboard params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Dashboard({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search, me] = await Promise.all([params, searchParams, getMe()]);
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'reports:read')) return <Alert severity="info">Tu rol no permite ver los informes.</Alert>;
  const query = analyticsQuerySchema.parse({ shop: shop === 'all' ? undefined : shop, range: firstParam(search, 'range') });
  let data: AnalyticsDashboard;
  try {
    data = await getAnalytics(tenant, query);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) notFound();
    if (error instanceof ApiError) return <Alert severity="error">No se pudieron leer las estadísticas de Shopify: {error.message}</Alert>;
    throw error;
  }
  return <AnalyticsDashboardView data={data} settingsHref={`/${tenant}/settings/shops`} />;
}
