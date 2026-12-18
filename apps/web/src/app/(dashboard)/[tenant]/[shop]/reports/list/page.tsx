import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { TableSkeleton } from '@/components/skeletons';
import { getReports } from '@/features/reports/api/reports.server';
import ReportsList from '@/features/reports/components/ReportsList';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Informes' };

type Props = PageProps<'/[tenant]/[shop]/reports/list'>;

export default function ReportsListPage({ params }: Props) {
  return (
    <Suspense fallback={<TableSkeleton />}>
      <List params={params} />
    </Suspense>
  );
}

async function List({ params }: Pick<Props, 'params'>) {
  const [{ tenant, shop }, me] = await Promise.all([params, getMe()]);
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'reports:read')) return <Alert severity="info">Tu rol no permite ver los informes.</Alert>;
  const reports = await getReports(tenant);
  return <ReportsList initial={reports} basePath={`/${tenant}/${shop}`} tenant={tenant} />;
}
