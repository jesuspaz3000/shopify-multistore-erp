'use client';

import type { ReportResult } from '@erp/contracts';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { alpha, useTheme } from '@mui/material/styles';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { BarChart } from '@mui/x-charts/BarChart';
import { LineChart } from '@mui/x-charts/LineChart';
import { PieChart } from '@mui/x-charts/PieChart';
import { useState } from 'react';
import { percent } from '@/features/growth/growth-format';
import { csvFileName, formatAxis, formatCell, formatTime, isNumericColumn, isTimeColumn, toCsv } from '../report-format';
import { type ModelColumn, type ReportModel, reportModel } from '../report-model';

const EMPTY = 'No hay datos para este rango de fechas';
const MAX_BARS = 15;
const MAX_SERIES = 6;
const MAX_SLICES = 8;

type Cell = ReportResult['rows'][number][number];
type Viz = { metrics: string[]; type: string | null };
/** "11–18 dic 2026" y "3–10 dic 2026" (null si la consulta no tiene periodo o comparación que entendamos). */
export type PeriodLabels = { current: string | null; previous: string | null };

const num = (v: Cell | undefined) => (typeof v === 'number' ? v : null);
const runningSum = (data: (number | null)[]) => {
  let sum = 0;
  return data.map((v) => (v === null ? null : (sum += v)));
};

/** Resultado de un informe: totales, gráfico (según VISUALIZE) y tabla con la comparación debajo de cada valor. */
export default function ReportResultView({ result, viz, cumulative, labels }: { result: ReportResult; viz: Viz; cumulative: boolean; labels: PeriodLabels }) {
  const model = reportModel(result);
  const visualized = model.metrics.filter((m) => viz.metrics.includes(m.c.name));
  const shown = visualized.length ? visualized : model.metrics.slice(0, 1);
  return (
    <Stack spacing={2}>
      {viz.type !== 'table' && shown.length > 0 && <ReportChart result={result} model={model} metrics={shown} type={viz.type} cumulative={cumulative} labels={labels} />}
      <ReportTable result={result} model={model} labels={labels} />
    </Stack>
  );
}

function useSeriesColors() {
  const theme = useTheme();
  return [theme.palette.info.main, '#8b5cf6', '#f59e0b', '#10b981', '#ef4444', '#ec4899'];
}

function Totals({ result, model, metrics, big }: { result: ReportResult; model: ReportModel; metrics: ModelColumn[]; big: boolean }) {
  return (
    <Stack direction="row" sx={{ flexWrap: 'wrap', columnGap: 4, rowGap: 1.5, mb: 1 }}>
      {metrics.map((m) => {
        const total = model.total(m.c.base);
        const change = model.change(m.c.base);
        return (
          <Box key={m.c.name} sx={{ minWidth: 0 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }} noWrap>
              {m.c.label}
            </Typography>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline' }}>
              <Typography sx={{ fontSize: big ? 40 : 24, fontWeight: 600, lineHeight: 1.3 }}>{total === null ? '—' : formatCell(total, m.c, result.currency, result.timezone)}</Typography>
              {change !== null && change !== 0 && (
                <Stack
                  direction="row"
                  sx={{ alignItems: 'center', color: change > 0 ? 'success.main' : 'error.main', fontSize: 13, fontWeight: 600 }}
                  aria-label={`${change > 0 ? 'Sube' : 'Baja'} ${percent(Math.abs(change))}`}
                >
                  {change > 0 ? <ArrowUpwardIcon sx={{ fontSize: 14 }} /> : <ArrowDownwardIcon sx={{ fontSize: 14 }} />}
                  {percent(Math.abs(change))}
                </Stack>
              )}
            </Stack>
          </Box>
        );
      })}
    </Stack>
  );
}

function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'center', flexWrap: 'wrap', columnGap: 2.5, rowGap: 0.5, mt: 1 }} aria-label="Leyenda">
      {items.map((it) => (
        <Stack key={it.label} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <Box sx={{ width: 14, height: 0, borderTop: 2, borderStyle: it.dashed ? 'dashed' : 'solid', borderColor: it.color }} />
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {it.label}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
}

function ReportChart({ result, model, metrics, type, cumulative, labels }: { result: ReportResult; model: ReportModel; metrics: ModelColumn[]; type: string | null; cumulative: boolean; labels: PeriodLabels }) {
  const colors = useSeriesColors();
  const { rows } = result;
  const { time, dims } = model;
  const first = metrics[0]!;
  const fmt = (m: ModelColumn) => (v: number | null) => (v === null ? '—' : formatCell(v, m.c, result.currency, result.timezone));
  const axis = (v: number) => formatAxis(v, first.c.type, result.currency);
  const empty = (
    <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', py: 8 }}>
      {EMPTY}
    </Typography>
  );

  let chart: React.ReactNode = null;
  let legend: React.ReactNode = null;

  if (type === 'single_metric' || (!time && !dims.length)) {
    // Solo los totales, en grande.
  } else if (!rows.length) {
    chart = empty;
  } else if (time && dims.length) {
    // Serie temporal agrupada: una línea por valor de la dimensión (los más grandes).
    const key = (r: Cell[]) => dims.map((d) => r[d.i] ?? '—').join(' · ');
    const times = [...new Set(rows.map((r) => String(r[time.i] ?? '')))].sort();
    const sums = new Map<string, number>();
    for (const r of rows) sums.set(key(r), (sums.get(key(r)) ?? 0) + (num(r[first.i]) ?? 0));
    const top = [...sums.entries()].sort((a, b) => b[1] - a[1]).slice(0, MAX_SERIES).map(([k]) => k);
    const series = top.map((k, n) => {
      const byTime = new Map(rows.filter((r) => key(r) === k).map((r) => [String(r[time.i]), num(r[first.i])]));
      const data = times.map((t) => byTime.get(t) ?? 0);
      return { id: `s${n}`, label: k, data: cumulative ? runningSum(data) : data, color: colors[n % colors.length], valueFormatter: fmt(first) };
    });
    const x = times.map((t) => formatTime(t, time.c.type, result.timezone));
    chart =
      type === 'bar' || type === 'stacked_bar' ? (
        <BarChart height={300} grid={{ horizontal: true }} xAxis={[{ scaleType: 'band', data: x, tickLabelStyle: { fontSize: 11 } }]} yAxis={[{ width: 64, valueFormatter: axis, tickLabelStyle: { fontSize: 11 } }]} series={series.map((s) => ({ ...s, stack: type === 'stacked_bar' ? 'a' : undefined }))} hideLegend />
      ) : (
        <LineChart height={300} grid={{ horizontal: true }} xAxis={[{ scaleType: 'point', data: x, tickLabelStyle: { fontSize: 11 } }]} yAxis={[{ min: 0, width: 64, valueFormatter: axis, tickLabelStyle: { fontSize: 11 } }]} series={series.map((s) => ({ ...s, curve: 'monotoneX' as const, showMark: false }))} hideLegend />
      );
    legend = <Legend items={series.map((s) => ({ label: s.label, color: s.color! }))} />;
  } else if (time) {
    // Serie temporal: cada métrica en su color; el periodo de comparación punteado.
    const x = rows.map((r) => (typeof r[time.i] === 'string' ? formatTime(r[time.i] as string, time.c.type, result.timezone) : ''));
    const series = metrics.flatMap((m, n) => {
      const color = colors[n % colors.length]!;
      const prev = model.comparisonOf(m.c.base);
      const current = rows.map((r) => num(r[m.i]));
      const out = [{ id: `c${n}`, label: metrics.length > 1 ? m.c.label : (labels.current ?? m.c.label), data: cumulative ? runningSum(current) : current, color, valueFormatter: fmt(m) }];
      if (prev >= 0) {
        const previous = rows.map((r) => num(r[prev]));
        out.unshift({ id: `p${n}`, label: `${m.c.label} (${labels.previous ?? 'comparación'})`, data: cumulative ? runningSum(previous) : previous, color: alpha(color, 0.55), valueFormatter: fmt(m) });
      }
      return out;
    });
    chart =
      type === 'bar' || type === 'stacked_bar' ? (
        <BarChart
          height={300}
          grid={{ horizontal: true }}
          margin={{ top: 16, right: 16, bottom: 8, left: 8 }}
          xAxis={[{ scaleType: 'band', data: x, tickLabelStyle: { fontSize: 11 } }]}
          yAxis={[{ min: 0, width: 64, tickNumber: 4, valueFormatter: axis, tickLabelStyle: { fontSize: 11 } }]}
          series={series.map((s) => ({ ...s, stack: type === 'stacked_bar' && !s.id.startsWith('p') ? 'a' : undefined }))}
          hideLegend
        />
      ) : (
        <LineChart
          height={300}
          grid={{ horizontal: true }}
          margin={{ top: 16, right: 32, bottom: 8, left: 8 }}
          xAxis={[{ scaleType: 'point', data: x, tickLabelStyle: { fontSize: 11 }, disableTicks: true }]}
          yAxis={[{ min: 0, width: 64, tickNumber: 4, valueFormatter: axis, tickLabelStyle: { fontSize: 11 }, disableLine: true, disableTicks: true }]}
          series={series.map((s) => ({ ...s, curve: 'monotoneX' as const, showMark: rows.length === 1 }))}
          hideLegend
          sx={{ '& .MuiLineChart-root path[data-series^="p"], & path[data-series^="p"]': { strokeDasharray: '4 4' } }}
        />
      );
    legend = (
      <Legend
        items={
          metrics.length > 1
            ? [...metrics.map((m, n) => ({ label: m.c.label, color: colors[n % colors.length]! })), ...(model.hasComparison ? [{ label: labels.previous ?? 'Comparación', color: 'text.disabled', dashed: true }] : [])]
            : [{ label: labels.current ?? first.c.label, color: colors[0]! }, ...(model.comparisonOf(first.c.base) >= 0 ? [{ label: labels.previous ?? 'Comparación', color: alpha(colors[0]!, 0.55), dashed: true }] : [])]
        }
      />
    );
  } else {
    // Por grupos: barras (horizontales por defecto) o dona.
    const label = (r: Cell[]) => dims.map((d) => r[d.i]).filter((v) => v !== null && v !== '').join(' · ') || 'Desconocido';
    const prev = model.comparisonOf(first.c.base);
    const items = rows
      .map((r) => ({ label: label(r), value: num(r[first.i]) ?? 0, previous: prev >= 0 ? (num(r[prev]) ?? 0) : null }))
      .filter((b) => b.value !== 0 || (b.previous ?? 0) !== 0)
      .sort((a, b) => b.value - a.value);
    if (!items.length) chart = empty;
    else if (type === 'donut') {
      const top = items.slice(0, MAX_SLICES);
      const rest = items.slice(MAX_SLICES).reduce((s, b) => s + b.value, 0);
      const slices = [...top, ...(rest ? [{ label: 'Otros', value: rest }] : [])].filter((b) => b.value > 0);
      chart = (
        <PieChart
          height={260}
          series={[{ data: slices.map((s, n) => ({ id: n, label: s.label, value: s.value, color: colors[n % colors.length] })), innerRadius: 70, outerRadius: 110, paddingAngle: 1, cornerRadius: 3, valueFormatter: (v) => fmt(first)(v.value) }]}
          slotProps={{ legend: { direction: 'vertical', position: { vertical: 'middle', horizontal: 'end' } } }}
        />
      );
    } else {
      const bars = items.slice(0, MAX_BARS);
      const horizontal = type !== 'bar' && type !== 'stacked_bar';
      const series = [
        ...(prev >= 0 ? [{ id: 'p', label: labels.previous ?? 'Comparación', data: bars.map((b) => b.previous), color: alpha(colors[0]!, 0.4), valueFormatter: fmt(first) }] : []),
        { id: 'c', label: labels.current ?? first.c.label, data: bars.map((b) => b.value), color: colors[0], valueFormatter: fmt(first) },
      ];
      const band = { scaleType: 'band' as const, data: bars.map((b) => b.label), tickLabelStyle: { fontSize: 11 } };
      const value = { min: 0, tickNumber: 4, valueFormatter: axis, tickLabelStyle: { fontSize: 11 } };
      chart = horizontal ? (
        <BarChart layout="horizontal" height={Math.max(160, bars.length * (prev >= 0 ? 44 : 34) + 40)} margin={{ top: 8, right: 32, bottom: 8, left: 8 }} grid={{ vertical: true }} yAxis={[{ ...band, width: 180, disableTicks: true }]} xAxis={[value]} series={series} hideLegend />
      ) : (
        <BarChart height={300} margin={{ top: 8, right: 16, bottom: 8, left: 8 }} grid={{ horizontal: true }} xAxis={[band]} yAxis={[{ ...value, width: 64 }]} series={series} hideLegend />
      );
      if (prev >= 0) legend = <Legend items={[{ label: labels.current ?? first.c.label, color: colors[0]! }, { label: labels.previous ?? 'Comparación', color: alpha(colors[0]!, 0.4) }]} />;
    }
  }

  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }} component="section" aria-label="Gráfico">
      <Totals result={result} model={model} metrics={metrics} big={!chart} />
      {chart && <Box sx={{ mx: -1 }}>{chart}</Box>}
      {legend}
    </Paper>
  );
}

type Sort = { index: number; dir: 'asc' | 'desc' } | null;

function ReportTable({ result, model, labels }: { result: ReportResult; model: ReportModel; labels: PeriodLabels }) {
  const [sort, setSort] = useState<Sort>(null);
  const cols = [model.time, ...model.dims, ...model.metrics].filter((x): x is ModelColumn => !!x).sort((a, b) => a.i - b.i);
  const pairs = new Map(cols.map((x) => [x.i, model.comparisonOf(x.c.base)]));
  const rows = sort
    ? [...result.rows].sort((a, b) => {
        const [x, y] = [a[sort.index], b[sort.index]];
        const cmp = x === null ? 1 : y === null ? -1 : typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es');
        return sort.dir === 'asc' ? cmp : -cmp;
      })
    : result.rows;
  const showTotals = model.hasTotals && result.rows.length > 1;
  const cell = (v: Cell | undefined, x: ModelColumn) => formatCell(v ?? null, x.c, result.currency, result.timezone);

  const download = () => {
    const url = URL.createObjectURL(new Blob([toCsv(result)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: csvFileName(result.name, result.ranAt) });
    a.click();
    URL.revokeObjectURL(url);
  };

  const twoLines = (current: React.ReactNode, previous: React.ReactNode | null, strong = false) => (
    <>
      <Box component="span" sx={{ display: 'block', fontWeight: strong ? 600 : undefined }}>
        {current}
      </Box>
      {previous !== null && (
        <Box component="span" sx={{ display: 'block', color: 'text.secondary', fontWeight: strong ? 600 : undefined }}>
          {previous}
        </Box>
      )}
    </>
  );

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }} component="section" aria-label="Tabla">
      <Stack direction="row" sx={{ px: 1, py: 0.5, justifyContent: 'flex-end' }}>
        <Tooltip title="Exportar CSV">
          <span>
            <IconButton size="small" aria-label="Exportar CSV" onClick={download} disabled={!result.columns.length}>
              <FileDownloadOutlinedIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Stack>
      <TableContainer sx={{ maxHeight: 640 }}>
        <Table size="small" stickyHeader aria-label="Resultado del informe">
          <TableHead>
            <TableRow>
              {cols.map((x) => (
                <TableCell key={x.c.name} align={isNumericColumn(x.c) && !model.dims.includes(x) ? 'right' : 'left'} sx={{ whiteSpace: 'nowrap', fontWeight: 600 }} sortDirection={sort?.index === x.i ? sort.dir : false}>
                  <TableSortLabel
                    active={sort?.index === x.i}
                    direction={sort?.index === x.i ? sort.dir : 'asc'}
                    onClick={() => setSort((s) => (s?.index !== x.i ? { index: x.i, dir: isNumericColumn(x.c) ? 'desc' : 'asc' } : s.dir === 'asc' ? { index: x.i, dir: 'desc' } : { index: x.i, dir: 'asc' }))}
                  >
                    {x.c.label}
                  </TableSortLabel>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {showTotals && (
              <TableRow sx={{ bgcolor: 'action.hover' }} aria-label="Totales">
                {cols.map((x, n) => {
                  const metric = model.metrics.includes(x);
                  const prevTotal = model.comparisonTotal(x.c.base);
                  return (
                    <TableCell key={x.c.name} align={metric ? 'right' : 'left'} sx={{ whiteSpace: 'nowrap' }}>
                      {n === 0
                        ? twoLines(labels.current ?? 'Total', model.hasComparison ? (labels.previous ?? 'Comparación') : null, true)
                        : metric
                          ? twoLines(model.total(x.c.base) === null ? '—' : cell(model.total(x.c.base), x), model.comparisonOf(x.c.base) >= 0 ? (prevTotal === null ? '—' : cell(prevTotal, x)) : null, true)
                          : null}
                    </TableCell>
                  );
                })}
              </TableRow>
            )}
            {rows.map((r, i) => (
              // Las filas no tienen id propio: se usa la posición.
              <TableRow key={i} hover>
                {cols.map((x) => {
                  const p = pairs.get(x.i) ?? -1;
                  return (
                    <TableCell key={x.c.name} align={model.metrics.includes(x) ? 'right' : 'left'} sx={{ whiteSpace: model.metrics.includes(x) || isTimeColumn(x.c) ? 'nowrap' : 'normal' }}>
                      {twoLines(cell(r[x.i], x), p >= 0 ? cell(r[p], { c: result.columns[p]!, i: p }) : null)}
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell colSpan={Math.max(1, cols.length)} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                  {EMPTY}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
      <Typography variant="body2" sx={{ textAlign: 'center', py: 1, borderTop: 1, borderColor: 'divider' }}>
        {result.rows.length === 1 ? '1 fila' : `${result.rows.length.toLocaleString('es')} filas`}
      </Typography>
    </Paper>
  );
}
