'use client';

import {
  type AnalyticsDashboard,
  type AnalyticsMetric,
  type AnalyticsRow,
  FUNNEL_LABELS,
  SALES_BREAKDOWN_LABELS,
} from '@erp/contracts';
import BarChartIcon from '@mui/icons-material/BarChart';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { alpha, useTheme } from '@mui/material/styles';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { LineChart } from '@mui/x-charts/LineChart';
import { PieChart } from '@mui/x-charts/PieChart';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import type { ReactNode } from 'react';
import GrowthControls from '@/features/growth/components/GrowthControls';
import GrowthNotices from '@/features/growth/components/GrowthNotices';
import { ChangeText } from '@/features/growth/components/SalesChart';
import { money, percent, periodLabel, pointLabel } from '@/features/growth/growth-format';

type Props = { data: AnalyticsDashboard; settingsHref: string };
type Fmt = (v: number) => string;

const EMPTY = 'No hay datos para este rango de fechas';

/** Panel de control de Informes y estadísticas, como en Shopify: todo leído en vivo de Shopify y comparado con el periodo anterior. */
export default function AnalyticsDashboardView({ data, settingsHref }: Props) {
  const cur: Fmt = (v) => money(v, data.currency);
  const count: Fmt = (v) => v.toLocaleString('es');
  const pct: Fmt = (v) => percent(v);
  const s = data.totalSales.series;
  const compared = periodLabel(s[0]?.previousAt, s.at(-1)?.previousAt);

  return (
    <Stack spacing={2.5}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <BarChartIcon sx={{ color: 'text.secondary' }} />
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Informes y estadísticas
          </Typography>
        </Stack>
      </Stack>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <GrowthControls range={data.range} />
        {compared && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Comparado con {compared}
          </Typography>
        )}
        {data.currency && (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            · {data.currency}
          </Typography>
        )}
      </Stack>

      <GrowthNotices data={data} settingsHref={settingsHref} subject="Todo este panel" />

      <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }} component="section" aria-label="Panel de control">
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1.5 }}>
          Panel de control
        </Typography>
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' } }}>
          <Kpi title="Ventas brutas" metric={data.grossSales} format={cur} />
          <Kpi title="Tasa de clientes habituales" metric={data.returningCustomerRate} format={pct} />
          <Kpi title="Pedidos preparados" metric={data.ordersFulfilled} format={count} />
          <Kpi title="Pedidos" metric={data.orders} format={count} />
        </Box>
      </Paper>

      <Grid cols="2fr 1fr">
        <Card title="Ventas totales a lo largo del tiempo">
          <TimeChart data={data} metric={data.totalSales} format={cur} height={300} />
        </Card>
        <Card title="Desglose de ventas totales">
          <Stack>
            {data.breakdown.map((b, i) => (
              <Stack
                key={b.key}
                direction="row"
                sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, px: 1, py: 0.9, borderRadius: 1, bgcolor: i % 2 ? 'action.hover' : 'transparent' }}
              >
                <Typography variant="body2" sx={{ color: 'primary.main' }}>
                  {SALES_BREAKDOWN_LABELS[b.key]}
                </Typography>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {cur(b.value)}
                  </Typography>
                  <Box sx={{ minWidth: 48, textAlign: 'right' }}>
                    <ChangeText current={b.value} previous={b.previous} size="caption" />
                  </Box>
                </Stack>
              </Stack>
            ))}
          </Stack>
        </Card>
      </Grid>

      <Grid cols="1fr 1fr 1fr">
        <Card title="Ventas totales por canal de ventas">
          <Bars rows={data.salesByChannel} format={cur} />
        </Card>
        <Card title="Valor medio del pedido a lo largo del tiempo">
          <TimeChart data={data} metric={data.averageOrderValue} format={cur} />
        </Card>
        <Card title="Ventas totales por producto">
          <Bars rows={data.salesByProduct} format={cur} />
        </Card>
      </Grid>

      <Grid cols="1fr 1fr 1fr">
        <Card title="Sesiones a lo largo del tiempo">
          <TimeChart data={data} metric={data.sessions} format={count} />
        </Card>
        <Card title="Tasa de conversión a lo largo del tiempo">
          <TimeChart data={data} metric={data.conversionRate} format={pct} percentAxis />
        </Card>
        <Card title="Desglose de la tasa de conversión">
          <Funnel data={data} />
        </Card>
      </Grid>

      <Grid cols="1fr 1fr 1fr">
        <Card title="Sesiones por tipo de dispositivo">
          <Donut rows={data.sessionsByDevice} />
        </Card>
        <Card title="Sesiones por ubicación">
          <Bars rows={data.sessionsByLocation} format={count} />
        </Card>
        <Card title="Ventas totales por referente social">
          <Bars rows={data.salesBySocialReferrer} format={cur} />
        </Card>
      </Grid>

      <Grid cols="2fr 1fr">
        <Card title="Análisis de cohorte de clientes">
          <Cohorts data={data} />
        </Card>
        <Card title="Sesiones por página de destino">
          <Bars rows={data.sessionsByLandingPage} format={count} />
        </Card>
      </Grid>

      <Grid cols="1fr 1fr 1fr">
        <Card title="Sesiones por fuente social">
          <Bars rows={data.sessionsBySocialSource} format={count} />
        </Card>
        <Card title="Ventas totales por referente">
          <Bars rows={data.salesByReferrer} format={cur} />
        </Card>
        <Card title="Sesiones por referente">
          <Bars rows={data.sessionsByReferrer} format={count} />
        </Card>
      </Grid>

      <Grid cols="2fr 1fr">
        <Card title="Rendimiento por canal de marketing">
          {data.marketingChannels.length ? (
            <Stack spacing={1.5}>
              {data.marketingChannels.map((m) => (
                <Box key={m.channel}>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {m.channel}
                    {m.trafficType && (
                      <Typography component="span" variant="caption" sx={{ color: 'text.secondary', ml: 1 }}>
                        {m.trafficType}
                      </Typography>
                    )}
                  </Typography>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {cur(m.sales)} en ventas · {count(m.sessions)} {m.sessions === 1 ? 'sesión' : 'sesiones'}
                  </Typography>
                </Box>
              ))}
            </Stack>
          ) : (
            <Empty />
          )}
        </Card>
        <Card title="Ventas totales por sucursal de POS">
          <Bars rows={data.salesByPosLocation} format={cur} />
        </Card>
      </Grid>

      <Grid cols="1fr 1fr">
        <Card title="Productos por tasa de ventas directas">
          {data.sellThrough.length ? (
            <Stack spacing={1.5}>
              {data.sellThrough.map((r) => (
                <Box key={r.label}>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {r.label}
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {pct(r.value)}
                    </Typography>
                    <ChangeText current={r.value} previous={r.previous ?? 0} size="caption" />
                  </Stack>
                </Box>
              ))}
            </Stack>
          ) : (
            <Empty />
          )}
        </Card>
        <Card title="Total de ventas del personal de POS">
          <Bars rows={data.salesByPosStaff} format={cur} />
        </Card>
      </Grid>
    </Stack>
  );
}

// ---------- piezas ----------

function Grid({ cols, children }: { cols: string; children: ReactNode }) {
  return <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: cols } }}>{children}</Box>;
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" component="section" aria-label={title} sx={{ p: 2, borderRadius: 3, minWidth: 0, minHeight: 200, display: 'flex', flexDirection: 'column' }}>
      <Typography variant="body2" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
        {title}
      </Typography>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>{children}</Box>
    </Paper>
  );
}

export function Empty() {
  return (
    <Typography variant="body2" sx={{ color: 'text.secondary', m: 'auto', py: 4, textAlign: 'center' }}>
      {EMPTY}
    </Typography>
  );
}

/** Indicador del panel: valor, variación y una línea pequeña. */
function Kpi({ title, metric, format }: { title: string; metric: AnalyticsMetric; format: Fmt }) {
  const theme = useTheme();
  const values = metric.series.map((p) => p.value ?? 0);
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-end', justifyContent: 'space-between', minWidth: 0 }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {title}
        </Typography>
        <Typography variant="h6" component="p" sx={{ fontWeight: 600 }}>
          {metric.value === null ? '—' : format(metric.value)}
        </Typography>
        {metric.value !== null && metric.previous !== null && <ChangeText current={metric.value} previous={metric.previous} size="caption" />}
      </Box>
      <Box sx={{ width: 120, flexShrink: 0 }} aria-hidden>
        <SparkLineChart data={values.length ? values : [0, 0]} height={40} color={theme.palette.info.main} curve="linear" />
      </Box>
    </Stack>
  );
}

/** Serie del periodo contra la del periodo anterior (punteada), con su total y la leyenda de fechas. */
function TimeChart({ data, metric, format, height = 220, percentAxis }: { data: AnalyticsDashboard; metric: AnalyticsMetric; format: Fmt; height?: number; percentAxis?: boolean }) {
  const theme = useTheme();
  const current = theme.palette.info.main;
  const previous = alpha(theme.palette.info.main, 0.5);
  const { series } = metric;
  const labels = series.map((p) => pointLabel(p.at, data.granularity, data.timezone));
  const max = Math.max(0, ...series.flatMap((p) => [p.value ?? 0, p.previousValue ?? 0]));
  const axis = (v: number) => (percentAxis ? percent(v) : new Intl.NumberFormat('es', { notation: 'compact', maximumFractionDigits: 1 }).format(v));
  const currentPeriod = periodLabel(series[0]?.at, series.at(-1)?.at);
  const previousPeriod = periodLabel(series[0]?.previousAt, series.at(-1)?.previousAt);
  const fmt = (v: number | null) => (v === null ? '—' : format(v));

  return (
    <>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
        <Typography variant="h5" component="p" sx={{ fontWeight: 600 }}>
          {metric.value === null ? '—' : format(metric.value)}
        </Typography>
        {metric.value !== null && metric.previous !== null && <ChangeText current={metric.value} previous={metric.previous} />}
      </Stack>
      <Box sx={{ height, mx: -1 }}>
        <LineChart
          height={height}
          hideLegend
          localeText={{ noData: 'Sin datos para mostrar', loading: 'Cargando…' }}
          grid={{ horizontal: true }}
          margin={{ top: 12, right: 12, bottom: 4, left: 4 }}
          xAxis={[{ scaleType: 'point', data: labels, disableLine: true, disableTicks: true, tickLabelStyle: { fontSize: 11 } }]}
          yAxis={[
            { min: 0, max: max > 0 ? undefined : percentAxis ? 1 : 10, tickNumber: 3, disableLine: true, disableTicks: true, width: 48, valueFormatter: axis, tickLabelStyle: { fontSize: 11 } },
          ]}
          series={[
            { id: 'previous', label: previousPeriod || 'Periodo anterior', data: series.map((p) => p.previousValue), color: previous, showMark: false, valueFormatter: fmt },
            { id: 'current', label: currentPeriod || 'Periodo actual', data: series.map((p) => p.value), color: current, showMark: false, valueFormatter: fmt },
          ]}
          sx={{ '& path[data-series="previous"]': { strokeDasharray: '4 4' } }}
        />
      </Box>
      <Stack direction="row" spacing={2.5} sx={{ justifyContent: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
        <Legend color={current} label={currentPeriod} />
        <Legend color={previous} label={previousPeriod} dashed />
      </Stack>
    </>
  );
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  if (!label) return null;
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <Box sx={{ width: 14, height: 0, borderTop: `2px ${dashed ? 'dashed' : 'solid'} ${color}` }} />
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
    </Stack>
  );
}

/** Barras horizontales proporcionales al mayor valor (como "Sesiones por ubicación"). */
export function Bars({ rows, format }: { rows: AnalyticsRow[]; format: Fmt }) {
  if (!rows.length) return <Empty />;
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <Stack spacing={1.25} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
      {rows.map((r) => (
        <Box component="li" key={r.label}>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', wordBreak: 'break-word' }}>
            {r.label}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box sx={{ flex: 1, height: 18, borderRadius: 1, bgcolor: 'action.hover', overflow: 'hidden' }}>
              <Box sx={{ width: `${Math.max(2, (r.value / max) * 100)}%`, height: '100%', bgcolor: 'info.main', borderRadius: 1 }} />
            </Box>
            <Typography variant="body2" sx={{ minWidth: 56, textAlign: 'right', fontWeight: 500 }}>
              {format(r.value)}
            </Typography>
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

function Donut({ rows }: { rows: AnalyticsRow[] }) {
  const theme = useTheme();
  if (!rows.length) return <Empty />;
  const colors = [theme.palette.info.main, theme.palette.secondary.main, theme.palette.success.main, theme.palette.warning.main, theme.palette.error.main];
  const total = rows.reduce((t, r) => t + r.value, 0);
  return (
    <Stack sx={{ alignItems: 'center' }}>
      <Box sx={{ position: 'relative', width: 200, height: 200 }}>
        <PieChart
          width={200}
          height={200}
          hideLegend
          margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
          series={[{ innerRadius: 70, outerRadius: 95, paddingAngle: 1, data: rows.map((r, i) => ({ id: r.label, value: r.value, label: r.label, color: colors[i % colors.length] })) }]}
        />
        <Typography variant="h5" component="p" sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', fontWeight: 600, pointerEvents: 'none' }}>
          {total.toLocaleString('es')}
        </Typography>
      </Box>
      <Stack direction="row" spacing={2} sx={{ mt: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
        {rows.map((r, i) => (
          <Stack key={r.label} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: colors[i % colors.length] }} />
            <Typography variant="caption">
              {r.label} ({r.value.toLocaleString('es')})
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Stack>
  );
}

/** Embudo: sesiones → carrito → pago → compra, con el % sobre las sesiones y la barra de cada paso. */
function Funnel({ data }: { data: AnalyticsDashboard }) {
  const base = data.funnel[0]?.count ?? 0;
  const prevBase = data.funnel[0]?.previous ?? 0;
  return (
    <>
      <Typography variant="h5" component="p" sx={{ fontWeight: 600 }}>
        {data.conversionRate.value === null ? '—' : percent(data.conversionRate.value)}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 1, mt: 1, flex: 1, minHeight: 180 }}>
        {data.funnel.map((f) => {
          const share = base ? f.count / base : 0;
          return (
            <Stack key={f.step} sx={{ minWidth: 0 }}>
              <Typography variant="caption" sx={{ color: 'text.secondary', lineHeight: 1.2, minHeight: 30 }}>
                {FUNNEL_LABELS[f.step]}
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                {percent(share)}
              </Typography>
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {f.count.toLocaleString('es')} · antes {percent(prevBase ? f.previous / prevBase : 0)}
              </Typography>
              <Box sx={{ flex: 1, display: 'flex', alignItems: 'flex-end', mt: 1 }}>
                <Box sx={{ width: '100%', height: `${Math.max(share * 100, base ? 1 : 0)}%`, minHeight: f.count ? 4 : 0, bgcolor: 'info.main', borderRadius: '4px 4px 0 0' }} />
              </Box>
            </Stack>
          );
        })}
      </Box>
    </>
  );
}

/** Cohortes: clientes de cada mes y el % que volvió a comprar en los meses siguientes (más oscuro = más alto). */
function Cohorts({ data }: { data: AnalyticsDashboard }) {
  const theme = useTheme();
  const month = (m: string) => new Intl.DateTimeFormat('es', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-01T00:00:00Z`)).replace('.', '').replace(' de ', ' ');
  const totalCustomers = data.cohorts.reduce((t, c) => t + c.customers, 0);
  // "Todas las cohortes": promedio ponderado por clientes de cada mes.
  const all = Array.from({ length: 12 }, (_, m) => {
    const rows = data.cohorts.filter((c) => c.retention.length > m);
    const size = rows.reduce((t, c) => t + c.customers, 0);
    return size ? rows.reduce((t, c) => t + c.retention[m]! * c.customers, 0) / size : 0;
  });
  const cell = (key: number, v: number | undefined) => (
    <TableCell
      key={key}
      align="center" sx={{ px: 0.5, py: 0.5, fontSize: 12, bgcolor: v === undefined ? 'transparent' : alpha(theme.palette.info.main, 0.08 + v * 0.7), color: v !== undefined && v > 0.5 ? 'common.white' : undefined }}>
      {v === undefined ? '' : percent(v)}
    </TableCell>
  );
  return (
    <TableContainer>
      <Table size="small" aria-label="Análisis de cohorte de clientes" sx={{ '& td, & th': { borderBottom: 0, whiteSpace: 'nowrap' } }}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ fontSize: 12 }}>Cohorte</TableCell>
            <TableCell align="right" sx={{ fontSize: 12 }}>
              Clientes
            </TableCell>
            {Array.from({ length: 12 }, (_, i) => (
              <TableCell key={i} align="center" sx={{ fontSize: 12, px: 0.5 }}>
                Mes {i}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          <TableRow>
            <TableCell sx={{ fontSize: 12, fontWeight: 600 }}>Todas las cohortes</TableCell>
            <TableCell align="right" sx={{ fontSize: 12, fontWeight: 600 }}>
              {totalCustomers.toLocaleString('es')}
            </TableCell>
            {all.map((v, i) => (
              <TableCell key={i} align="center" sx={{ fontSize: 12, fontWeight: 600, px: 0.5 }}>
                {percent(v)}
              </TableCell>
            ))}
          </TableRow>
          {data.cohorts.map((c) => (
            <TableRow key={c.month}>
              <TableCell sx={{ fontSize: 12 }}>{month(c.month)}</TableCell>
              <TableCell align="right" sx={{ fontSize: 12 }}>
                {c.customers.toLocaleString('es')}
              </TableCell>
              {Array.from({ length: 12 }, (_, i) => cell(i, c.retention[i]))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
