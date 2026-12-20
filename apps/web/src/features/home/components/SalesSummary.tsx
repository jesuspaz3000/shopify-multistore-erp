'use client';

import type { AnalyticsMetric, AnalyticsSummary } from '@erp/contracts';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import TextLink from '@/components/ui/TextLink';
import GrowthNotices from '@/features/growth/components/GrowthNotices';
import { ChangeText } from '@/features/growth/components/SalesChart';
import { money, percent, periodLabel } from '@/features/growth/growth-format';

type Props = { data: AnalyticsSummary; reportsHref: string; settingsHref: string };

/** Indicadores del periodo (como el inicio de Shopify): ventas, pedidos, sesiones y conversión con su variación. */
export default function SalesSummary({ data, reportsHref, settingsHref }: Props) {
  const s = data.totalSales.series;
  const compared = periodLabel(s[0]?.previousAt, s.at(-1)?.previousAt);
  const kpis: { title: string; metric: AnalyticsMetric; format: (v: number) => string }[] = [
    { title: 'Ventas totales', metric: data.totalSales, format: (v) => money(v, data.currency) },
    { title: 'Pedidos', metric: data.orders, format: (v) => v.toLocaleString('es') },
    { title: 'Sesiones', metric: data.sessions, format: (v) => v.toLocaleString('es') },
    { title: 'Tasa de conversión', metric: data.conversionRate, format: percent },
  ];

  return (
    <Stack spacing={1.5}>
      <GrowthNotices data={data} settingsHref={settingsHref} subject="El resumen de ventas" />
      {data.shops.included.length > 0 && (
        <Paper variant="outlined" component="section" aria-label="Resumen de ventas" sx={{ borderRadius: 3, overflow: 'hidden' }}>
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', lg: 'repeat(4, 1fr)' },
              '& > *': { borderColor: 'divider', borderStyle: 'solid', borderWidth: 0 },
              '& > *:not(:last-of-type)': { borderBottomWidth: { xs: 1, lg: 0 }, borderRightWidth: { lg: 1 } },
              '& > *:nth-of-type(odd)': { borderRightWidth: { sm: 1 } },
              '& > *:nth-of-type(3)': { borderBottomWidth: { sm: 0 } },
            }}
          >
            {kpis.map((k) => (
              <Kpi key={k.title} {...k} />
            ))}
          </Box>
          <Stack direction="row" sx={{ px: 2, py: 1, borderTop: 1, borderColor: 'divider', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {compared ? `Comparado con ${compared}` : 'Comparado con el periodo anterior'}
              {data.currency ? ` · ${data.currency}` : ''}
            </Typography>
            <TextLink href={reportsHref} variant="caption">
              Ver informes y estadísticas
            </TextLink>
          </Stack>
        </Paper>
      )}
    </Stack>
  );
}

function Kpi({ title, metric, format }: { title: string; metric: AnalyticsMetric; format: (v: number) => string }) {
  const theme = useTheme();
  const values = metric.series.map((p) => p.value ?? 0);
  return (
    <Stack direction="row" spacing={1} sx={{ p: 2, alignItems: 'flex-end', justifyContent: 'space-between', minWidth: 0 }} data-testid="home-kpi">
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {title}
        </Typography>
        <Typography variant="h6" component="p" sx={{ fontWeight: 600 }}>
          {metric.value === null ? '—' : format(metric.value)}
        </Typography>
        {metric.value !== null && metric.previous !== null ? (
          <ChangeText current={metric.value} previous={metric.previous} size="caption" />
        ) : (
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            —
          </Typography>
        )}
      </Box>
      <Box sx={{ width: 96, flexShrink: 0 }} aria-hidden>
        <SparkLineChart data={values.length ? values : [0, 0]} height={40} color={theme.palette.info.main} curve="linear" />
      </Box>
    </Stack>
  );
}
