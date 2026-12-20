import { analyticsQuerySchema } from '@erp/contracts';
import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import GrowthControls from '@/features/growth/components/GrowthControls';
import { getAnalyticsSummary, getHomeOverview } from '@/features/home/api/home.server';
import BusinessNumbers from '@/features/home/components/BusinessNumbers';
import PendingTasks from '@/features/home/components/PendingTasks';
import SalesSummary from '@/features/home/components/SalesSummary';
import SetupGuide from '@/features/home/components/SetupGuide';
import TopProducts from '@/features/home/components/TopProducts';
import { setupSteps } from '@/features/home/home-tasks';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Resumen' };

type Props = PageProps<'/[tenant]/[shop]'>;
type Ctx = { tenant: string; shop: string; shopHandle?: string; range: ReturnType<typeof analyticsQuerySchema.parse>['range'] };

// Cada bloque se lee en su propio <Suspense>: lo del ERP aparece aunque Shopify tarde.
export default function OverviewPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Overview({ params, searchParams }: Props) {
  const [{ tenant, shop }, search, me] = await Promise.all([params, searchParams, getMe()]);
  if (!me) redirect('/login');
  const membership = me.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  const shops = await getShopOptions(tenant);
  const current = shops.find((s) => s.handle === shop);
  const shopHandle = shop === 'all' ? undefined : shop;
  const { range } = analyticsQuerySchema.parse({ range: firstParam(search, 'range') });
  const ctx: Ctx = { tenant, shop, shopHandle, range };
  const reports = can(membership, 'reports:read');

  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Hola, {me.user.firstName}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {current ? `Esto es lo que pasa en ${current.name}` : 'Esto es lo que pasa en tus tiendas'}
          </Typography>
        </Box>
        {reports && <GrowthControls range={range} />}
      </Stack>

      {reports && (
        <Suspense key={range} fallback={<Skeleton variant="rounded" height={132} sx={{ borderRadius: 3 }} />}>
          <Sales {...ctx} />
        </Suspense>
      )}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 7, lg: 8 }}>
          <Suspense fallback={<Skeleton variant="rounded" height={220} sx={{ borderRadius: 3 }} />}>
            <Tasks {...ctx} />
          </Suspense>
        </Grid>
        <Grid size={{ xs: 12, md: 5, lg: 4 }}>
          <Stack spacing={3}>
            {reports && (
              <Suspense key={range} fallback={<Skeleton variant="rounded" height={200} sx={{ borderRadius: 3 }} />}>
                <Top {...ctx} />
              </Suspense>
            )}
            <Suspense fallback={<Skeleton variant="rounded" height={200} sx={{ borderRadius: 3 }} />}>
              <Numbers {...ctx} />
            </Suspense>
          </Stack>
        </Grid>
      </Grid>
    </Stack>
  );
}

async function Sales({ tenant, shop, shopHandle, range }: Ctx) {
  const data = await getAnalyticsSummary(tenant, shopHandle, range);
  return <SalesSummary data={data} reportsHref={`/${tenant}/${shop}/reports?range=${range}`} settingsHref={`/${tenant}/settings/shops`} />;
}

async function Top({ tenant, shopHandle, range }: Ctx) {
  return <TopProducts data={await getAnalyticsSummary(tenant, shopHandle, range)} />;
}

async function Tasks({ tenant, shop, shopHandle }: Ctx) {
  const data = await getHomeOverview(tenant, shopHandle);
  const shopPath = `/${tenant}/${shop}`;
  const settingsPath = `/${tenant}/settings/shops`;
  return (
    <Stack spacing={3}>
      <SetupGuide steps={setupSteps(data, shopPath, settingsPath)} />
      <PendingTasks data={data} shopPath={shopPath} settingsPath={settingsPath} />
    </Stack>
  );
}

async function Numbers({ tenant, shop, shopHandle }: Ctx) {
  return <BusinessNumbers data={await getHomeOverview(tenant, shopHandle)} shopPath={`/${tenant}/${shop}`} tenantPath={`/${tenant}`} />;
}
