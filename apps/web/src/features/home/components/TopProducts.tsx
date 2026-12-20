'use client';

import type { AnalyticsSummary } from '@erp/contracts';
import { money } from '@/features/growth/growth-format';
import { Bars } from '@/features/reports/components/AnalyticsDashboardView';
import HomeCard from './HomeCard';

/** Productos que más vendieron en el periodo (ventas totales). */
export default function TopProducts({ data }: { data: AnalyticsSummary }) {
  if (data.shops.included.length === 0) return null;
  return (
    <HomeCard title="Más vendidos">
      <Bars rows={data.topProducts} format={(v) => money(v, data.currency)} />
    </HomeCard>
  );
}
