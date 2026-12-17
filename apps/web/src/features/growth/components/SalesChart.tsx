'use client';

import type { GrowthOverview } from '@erp/contracts';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { alpha, useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { LineChart } from '@mui/x-charts/LineChart';
import { change, money, percent, periodLabel, pointLabel } from '../growth-format';

/** Variación contra el periodo anterior: "▲ 12 %", "▼ 3 %" o "—" si antes no hubo nada. */
export function ChangeText({ current, previous, size = 'body2' }: { current: number; previous: number; size?: 'body2' | 'caption' }) {
  const c = change(current, previous);
  if (c === null) {
    return (
      <Typography variant={size} component="span" sx={{ color: 'text.secondary' }} aria-label="Sin datos del periodo anterior">
        —
      </Typography>
    );
  }
  const up = c >= 0;
  return (
    <Typography variant={size} component="span" sx={{ color: up ? 'success.main' : 'error.main', fontWeight: 500 }}>
      {up ? '▲' : '▼'} {percent(Math.abs(c))}
    </Typography>
  );
}

/** "Ventas atribuidas al marketing": total, variación y la serie contra el periodo anterior (línea punteada). */
export default function SalesChart({ data }: { data: GrowthOverview }) {
  const theme = useTheme();
  const { series } = data.sales;
  const current = theme.palette.primary.main;
  const previous = alpha(theme.palette.primary.main, 0.45);
  const labels = series.map((p) => pointLabel(p.at, data.granularity, data.timezone));
  const max = Math.max(0, ...series.flatMap((p) => [p.sales, p.previousSales]));
  const fmt = (v: number | null) => (v === null ? '' : money(v, data.currency));
  const axisMoney = (v: number) =>
    new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1, ...(data.currency ? { style: 'currency', currency: data.currency } : {}) }).format(v);
  const currentPeriod = periodLabel(series[0]?.at, series.at(-1)?.at);
  const previousPeriod = periodLabel(series[0]?.previousAt, series.at(-1)?.previousAt);

  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        Ventas atribuidas al marketing
      </Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
        <Typography variant="h5" component="p" sx={{ fontWeight: 600 }}>
          {money(data.sales.total, data.currency)}
        </Typography>
        <ChangeText current={data.sales.total} previous={data.sales.previousTotal} />
      </Stack>

      <Box sx={{ height: 280, mx: -1 }}>
        <LineChart
          height={280}
          hideLegend
          localeText={{ noData: 'Sin datos para mostrar', loading: 'Cargando…' }}
          grid={{ horizontal: true }}
          margin={{ top: 16, right: 16, bottom: 8, left: 8 }}
          xAxis={[{ scaleType: 'point', data: labels, disableLine: true, disableTicks: true, tickLabelStyle: { fontSize: 11 } }]}
          yAxis={[{ min: 0, max: max > 0 ? undefined : 10, tickNumber: 3, disableLine: true, disableTicks: true, width: 56, valueFormatter: axisMoney, tickLabelStyle: { fontSize: 11 } }]}
          series={[
            { id: 'previous', label: previousPeriod || 'Periodo anterior', data: series.map((p) => p.previousSales), color: previous, showMark: false, valueFormatter: fmt },
            { id: 'current', label: currentPeriod || 'Periodo actual', data: series.map((p) => p.sales), color: current, showMark: false, valueFormatter: fmt },
          ]}
          sx={{ '& path[data-series="previous"]': { strokeDasharray: '5 4' } }}
        />
      </Box>

      {/* Leyenda como en Shopify: el periodo actual y el anterior (punteado). */}
      <Stack direction="row" spacing={3} sx={{ justifyContent: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
        <Legend color={current} label={currentPeriod} />
        <Legend color={previous} label={previousPeriod} dashed />
      </Stack>
    </Paper>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  if (!label) return null;
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <Box sx={{ width: 16, height: 0, borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }} />
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
    </Stack>
  );
}
