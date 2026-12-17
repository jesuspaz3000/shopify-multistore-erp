import { ATTRIBUTION_MODEL_LABELS, channelLabel, type GrowthOverview, trafficTypeLabel } from '@erp/contracts';
import Box from '@mui/material/Box';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import { money, percent } from '../growth-format';
import GrowthControls from './GrowthControls';
import GrowthNotices from './GrowthNotices';
import SalesChart, { ChangeText } from './SalesChart';

type Props = { data: GrowthOverview; settingsHref: string };

function Kpi({ label, value, current, previous }: { label: string; value: string; current?: number; previous?: number }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, height: '100%' }}>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
        <Typography variant="h6" component="p" sx={{ fontWeight: 600 }}>
          {value}
        </Typography>
        {current !== undefined && previous !== undefined && <ChangeText current={current} previous={previous} size="caption" />}
      </Stack>
    </Paper>
  );
}

function DataTable({ title, label, head, rows, empty }: { title: string; label: string; head: string[]; rows: React.ReactNode[][]; empty: string }) {
  return (
    <Box component="section">
      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
        {title}
      </Typography>
      <Paper variant="outlined" sx={{ borderRadius: 3, overflowX: 'auto' }}>
        <Table size="small" aria-label={label}>
          <TableHead>
            <TableRow>
              {head.map((h, i) => (
                <TableCell key={h} align={i ? 'right' : 'left'} sx={{ whiteSpace: 'nowrap' }}>
                  {h}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={head.length} sx={{ color: 'text.secondary', py: 3 }}>
                  {empty}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((cells, r) => (
                <TableRow key={r} hover>
                  {cells.map((c, i) => (
                    <TableCell key={i} align={i ? 'right' : 'left'} sx={{ whiteSpace: 'nowrap' }}>
                      {c}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}

/** Atribución: ventas atribuidas con el modelo elegido, y el detalle por canal y por tipo de tráfico. */
export default function AttributionView({ data, settingsHref }: Props) {
  const { sales, sessions } = data;
  const aov = sales.orders ? sales.total / sales.orders : 0;
  const share = (n: number) => (sales.total ? percent(n / sales.total) : '—');
  const count = (n: number) => n.toLocaleString('es');

  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
        <Box>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Atribución
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Qué canales de marketing traen las ventas. Modelo: {ATTRIBUTION_MODEL_LABELS[data.model].help}
          </Typography>
        </Box>
        <GrowthControls range={data.range} model={data.model} showModel />
      </Stack>

      <GrowthNotices data={data} settingsHref={settingsHref} />

      <Grid container spacing={2}>
        <Grid size={{ xs: 6, md: 3 }}>
          <Kpi label="Ventas atribuidas" value={money(sales.total, data.currency)} current={sales.total} previous={sales.previousTotal} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Kpi label="Pedidos atribuidos" value={count(sales.orders)} current={sales.orders} previous={sales.previousOrders} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Kpi label="Sesiones" value={count(sessions.total)} current={sessions.total} previous={sessions.previousTotal} />
        </Grid>
        <Grid size={{ xs: 6, md: 3 }}>
          <Kpi label="Valor promedio del pedido" value={money(aov, data.currency)} />
        </Grid>
      </Grid>

      <SalesChart data={data} />

      <DataTable
        title="Canales"
        label="Ventas y sesiones por canal"
        head={['Canal', 'Sesiones', 'Pedidos', 'Ventas atribuidas', '% de las ventas']}
        empty="Sin sesiones ni ventas en este periodo."
        rows={data.channels.map((c) => [channelLabel(c.channel), count(c.sessions), count(c.orders), money(c.sales, data.currency), share(c.sales)])}
      />

      <DataTable
        title="Tipos de tráfico"
        label="Ventas y sesiones por tipo de tráfico"
        head={['Tipo', 'Sesiones', 'Periodo anterior', 'Pedidos', 'Ventas atribuidas']}
        empty="Sin sesiones ni ventas en este periodo."
        rows={data.traffic.map((t) => [trafficTypeLabel(t.type), count(t.sessions), count(t.previousSessions), count(t.orders), money(t.sales, data.currency)])}
      />

      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        Datos de los informes de marketing de Shopify; se actualizan cada pocos minutos.
        {data.shops.included.length > 1 ? ` Suma de ${data.shops.included.map((s) => s.name).join(', ')}.` : ''}
      </Typography>
    </Stack>
  );
}
