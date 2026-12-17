import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import AttributionView from '@/features/growth/components/AttributionView';
import { loadGrowth } from '@/features/growth/load-growth';

export const metadata: Metadata = { title: 'Atribución' };

type Props = PageProps<'/[tenant]/[shop]/growth/attribution'>;

export default function AttributionPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Attribution params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Attribution({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const result = await loadGrowth(tenant, shop, search);
  if ('alert' in result) return result.alert;
  return <AttributionView data={result.data} settingsHref={`/${tenant}/settings/shops`} />;
}
