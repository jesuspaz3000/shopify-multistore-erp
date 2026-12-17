import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import GrowthOverviewView from '@/features/growth/components/GrowthOverviewView';
import { loadGrowth } from '@/features/growth/load-growth';

export const metadata: Metadata = { title: 'Crecimiento' };

type Props = PageProps<'/[tenant]/[shop]/growth'>;

export default function GrowthPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Growth params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Growth({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const result = await loadGrowth(tenant, shop, search);
  if ('alert' in result) return result.alert;
  return <GrowthOverviewView data={result.data} basePath={`/${tenant}/${shop}/growth`} settingsHref={`/${tenant}/settings/shops`} />;
}
