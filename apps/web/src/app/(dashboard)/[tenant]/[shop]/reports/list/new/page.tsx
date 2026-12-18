import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import ReportPage from '@/features/reports/components/ReportPage';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Exploración' };

type Props = PageProps<'/[tenant]/[shop]/reports/list/new'>;

/** Exploración: escribir una consulta ShopifyQL, ver el resultado y guardarla como informe. ?q y ?name vienen de "Editar consulta". */
export default function NewExplorationPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <NewExploration params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NewExploration({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search, me] = await Promise.all([params, searchParams, getMe()]);
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'reports:read')) return <Alert severity="info">Tu rol no permite ver los informes.</Alert>;
  const q = firstParam(search, 'q')?.slice(0, 4000);
  const name = firstParam(search, 'name')?.slice(0, 120);
  return (
    <ReportPage
      tenant={tenant}
      basePath={`/${tenant}/${shop}`}
      shopSegment={shop}
      store={shop === 'all' ? firstParam(search, 'store') : undefined}
      mode="new"
      result={null}
      error={null}
      initialQuery={q}
      initialName={name ? `${name} (copia)` : undefined}
    />
  );
}
