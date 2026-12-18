import { type ExplorationDetail, type ReportResult, reportRunQuerySchema } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import { getExploration, getReports, runReport } from '@/features/reports/api/reports.server';
import ReportPage from '@/features/reports/components/ReportPage';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';
import { firstParam } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Informe' };

type Props = PageProps<'/[tenant]/[shop]/reports/list/[key]'>;

export default function ReportDetailPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Report params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Report({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop, key }, search, me] = await Promise.all([params, searchParams, getMe()]);
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'reports:read')) return <Alert severity="info">Tu rol no permite ver los informes.</Alert>;
  if (!/^[a-z0-9-]{1,60}$/.test(key)) notFound();

  const store = shop === 'all' ? firstParam(search, 'store') : undefined;
  const query = reportRunQuerySchema.parse({ shop: shop === 'all' ? store : shop, range: firstParam(search, 'range'), compare: firstParam(search, 'compare') });
  const isExploration = /^e-\d+$/.test(key);

  let exploration: ExplorationDetail | null = null;
  if (isExploration) {
    try {
      exploration = await getExploration(tenant, key);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) notFound();
      throw error;
    }
  }
  // Si Shopify falla (sin tienda conectada, sin permiso, consulta con errores…) la página se muestra igual con el aviso.
  let result: ReportResult | null = null;
  let message: string | null = null;
  try {
    result = await runReport(tenant, key, query);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && !isExploration) notFound();
    if (!(error instanceof ApiError)) throw error;
    message = error.message;
  }
  // Sin resultado: el nombre y la categoría salen de la lista.
  const meta = result ? null : ((await getReports(tenant)).find((r) => r.key === key) ?? null);
  return (
    <ReportPage
      tenant={tenant}
      basePath={`/${tenant}/${shop}`}
      shopSegment={shop}
      store={store}
      mode={isExploration ? 'exploration' : 'report'}
      result={result}
      error={message}
      exploration={exploration}
      reportKey={key}
      meta={meta}
    />
  );
}
