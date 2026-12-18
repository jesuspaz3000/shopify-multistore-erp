'use client';

import type { LiveView as LiveData } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import CloseFullscreenIcon from '@mui/icons-material/CloseFullscreen';
import CurrencyExchangeIcon from '@mui/icons-material/CurrencyExchange';
import OpenInFullIcon from '@mui/icons-material/OpenInFull';
import PublicIcon from '@mui/icons-material/Public';
import RemoveIcon from '@mui/icons-material/Remove';
import SearchIcon from '@mui/icons-material/Search';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import { keyframes, useTheme } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import dynamic from 'next/dynamic';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import GrowthNotices from '@/features/growth/components/GrowthNotices';
import { money } from '@/features/growth/growth-format';
import { getLiveView } from '../api/live.api';
import { LIVE_PLACES } from '../live-places';
import { Bars } from './AnalyticsDashboardView';
import type { LiveGlobeColors, LiveGlobeHandle } from './LiveGlobe';

// El globo usa WebGL: solo en el navegador.
const LiveGlobe = dynamic(() => import('./LiveGlobe'), {
  ssr: false,
  loading: () => (
    <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>
      <CircularProgress size={28} aria-label="Cargando el globo" />
    </Box>
  ),
});

/** Cada cuánto se vuelve a leer de Shopify (la API guarda medio minuto). */
const REFRESH_MS = 30_000;
const COLORS: LiveGlobeColors = { visitors: '#13a8f0', orders: '#8b6cf6' };

const pulse = keyframes`
  0% { box-shadow: 0 0 0 0 rgba(19, 168, 240, 0.6); }
  70% { box-shadow: 0 0 0 6px rgba(19, 168, 240, 0); }
  100% { box-shadow: 0 0 0 0 rgba(19, 168, 240, 0); }
`;

type Place = { label: string; lat: number; lng: number; group: string };

type Props = { initial: LiveData; tenant: string; shop: string | undefined; settingsHref: string };

/**
 * Vista en tiempo real, como en Shopify: a la izquierda las cifras de ahora y de hoy (con su propio scroll, sin barra),
 * a la derecha el globo fijo con los visitantes y pedidos. Se actualiza sola cada medio minuto.
 */
export default function LiveView({ initial, tenant, shop, settingsHref }: Props) {
  const theme = useTheme();
  const [data, setData] = useState(initial);
  const [stale, setStale] = useState(false);
  const [panel, setPanel] = useState(true);
  const [full, setFull] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const globe = useRef<LiveGlobeHandle>(null);

  // Actualización periódica (solo con la pestaña visible); si falla se queda lo último y se avisa.
  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const next = await getLiveView(tenant, shop);
        if (!cancelled) {
          setData(next);
          setStale(false);
        }
      } catch {
        if (!cancelled) setStale(true);
      }
    };
    const id = window.setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
    return () => {
      cancelled = true;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [tenant, shop]);

  useEffect(() => {
    const onChange = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void root.current?.requestFullscreen();
  };

  const places = useMemo<Place[]>(() => {
    const seen = new Set<string>();
    const live = [...data.visitors, ...data.orderPoints]
      .filter((p) => !seen.has(p.label) && seen.add(p.label))
      .map((p) => ({ label: p.label, lat: p.lat, lng: p.lng, group: 'Con actividad' }));
    return [...live, ...LIVE_PLACES.map(([label, lat, lng]) => ({ label, lat, lng, group: 'Países' }))];
  }, [data.visitors, data.orderPoints]);

  const cur = (v: number) => money(v, data.currency);
  const updated = new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(data.at));
  const b = data.behavior;
  const behaviorMax = Math.max(1, b.activeCarts, b.checkingOut, b.purchased);
  const customers = [
    { label: 'Nuevos', value: data.customers.new },
    { label: 'Habituales', value: data.customers.returning },
  ].filter((r) => r.value > 0);

  return (
    <Box
      ref={root}
      sx={{
        m: { xs: -2, sm: -3 },
        position: 'relative',
        display: 'flex',
        flexDirection: { xs: 'column', md: 'row' },
        height: { md: 'calc(100dvh - 64px)' },
        overflow: { md: 'hidden' },
        bgcolor: 'background.default',
        '&:fullscreen': { height: '100dvh' },
      }}
    >
      {/* Panel de cifras: scroll propio sin barra visible. */}
      {panel && (
        <Box
          component="section"
          aria-label="Cifras en tiempo real"
          sx={{
            order: { xs: 2, md: 1 },
            width: { md: 360 },
            flexShrink: 0,
            overflowY: { md: 'auto' },
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
            px: 2.5,
            pb: 3,
            position: 'relative',
            zIndex: 1,
          }}
        >
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', pt: 2, pb: 2 }}>
            <PublicIcon fontSize="small" />
            <Typography variant="subtitle1" component="h1" sx={{ fontWeight: 600 }}>
              Vista en tiempo real
            </Typography>
            <Tooltip title={`Actualizado a las ${updated}; se actualiza cada 30 segundos`}>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: stale ? 'warning.main' : COLORS.visitors, animation: stale ? 'none' : `${pulse} 2s infinite` }} />
                <Typography variant="caption" sx={{ color: stale ? 'warning.main' : 'text.secondary' }}>
                  {stale ? 'Sin conexión' : 'Ahora mismo'}
                </Typography>
              </Stack>
            </Tooltip>
          </Stack>

          {data.currency && <Chip size="small" icon={<CurrencyExchangeIcon />} label={`${data.currency} ${currencySymbol(data.currency)}`} sx={{ mb: 2 }} />}

          <Box sx={{ mb: 2 }}>
            <GrowthNotices data={data} settingsHref={settingsHref} subject="La vista en tiempo real" />
          </Box>

          <Stack spacing={3.5}>
            <Metric label="Visitantes ahora mismo" value={data.visitorsNow.toLocaleString('es')} />
            <Metric label="Ventas totales" value={cur(data.totalSales.value ?? 0)} series={data.totalSales.series.map((p) => p.value ?? 0)} />
            <Metric label="Sesiones" value={(data.sessions.value ?? 0).toLocaleString('es')} series={data.sessions.series.map((p) => p.value ?? 0)} />
            <Metric label="Pedidos" value={(data.orders.value ?? 0).toLocaleString('es')} series={data.orders.series.map((p) => p.value ?? 0)} />

            <Section title="Comportamiento de clientes">
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', height: 190 }}>
                {[
                  { label: 'Carritos activos', value: b.activeCarts },
                  { label: 'En el pago', value: b.checkingOut },
                  { label: 'Compras realizadas', value: b.purchased },
                ].map((s, i) => (
                  <Stack key={s.label} sx={{ minWidth: 0, pl: i ? 1 : 0, pr: 1, borderLeft: i ? 1 : 0, borderColor: 'divider' }}>
                    <Typography variant="caption" noWrap title={s.label}>
                      {s.label}
                    </Typography>
                    <Typography variant="body2">{s.value.toLocaleString('es')}</Typography>
                    <Box sx={{ flex: 1, display: 'flex', alignItems: 'flex-end' }}>
                      <Box sx={{ width: '100%', height: `${(s.value / behaviorMax) * 100}%`, bgcolor: COLORS.visitors, borderRadius: '4px 4px 0 0' }} />
                    </Box>
                  </Stack>
                ))}
              </Box>
            </Section>

            <Section title="Sesiones por ubicación">
              <Bars rows={data.sessionsByLocation} format={(v) => v.toLocaleString('es')} />
            </Section>

            <Card title="Clientes nuevos vs habituales">
              <Bars rows={customers} format={(v) => v.toLocaleString('es')} />
            </Card>
            <Card title="Ventas totales por producto">
              <Bars rows={data.salesByProduct} format={cur} />
            </Card>
          </Stack>
        </Box>
      )}

      {/* Globo fijo. */}
      <Box sx={{ order: { xs: 1, md: 2 }, flex: 1, position: 'relative', minHeight: { xs: 380, md: 0 }, overflow: 'hidden' }}>
        <LiveGlobe visitors={data.visitors} orders={data.orderPoints} colors={COLORS} controlRef={globe} />

        <Stack direction="row" spacing={1} sx={{ position: 'absolute', top: 12, right: 12, left: 12, justifyContent: 'flex-end', alignItems: 'center', zIndex: 1 }}>
          <Autocomplete
            size="small"
            options={places}
            groupBy={(p) => p.group}
            getOptionLabel={(p) => p.label}
            isOptionEqualToValue={(a, z) => a.label === z.label && a.group === z.group}
            onChange={(_, p) => p && globe.current?.goTo(p.lat, p.lng)}
            noOptionsText="Sin resultados"
            sx={{ width: { xs: '100%', sm: 280 }, maxWidth: 280, '& .MuiInputBase-root': { bgcolor: 'background.paper', borderRadius: 5 } }}
            renderInput={(params) => (
              <TextField
                {...params}
                placeholder="Buscar ubicación"
                slotProps={{
                  ...params.slotProps,
                  htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Buscar ubicación' },
                  input: {
                    ...params.slotProps.input,
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" />
                      </InputAdornment>
                    ),
                  },
                }}
              />
            )}
          />
          <RoundButton label={panel ? 'Ocultar las cifras' : 'Mostrar las cifras'} onClick={() => setPanel((v) => !v)}>
            {panel ? <VisibilityOutlinedIcon fontSize="small" /> : <VisibilityOffOutlinedIcon fontSize="small" />}
          </RoundButton>
          <RoundButton label={full ? 'Salir de pantalla completa' : 'Pantalla completa'} onClick={toggleFull}>
            {full ? <CloseFullscreenIcon fontSize="small" /> : <OpenInFullIcon fontSize="small" />}
          </RoundButton>
        </Stack>

        <Stack spacing={1} sx={{ position: 'absolute', right: 12, bottom: 56, zIndex: 1 }}>
          <RoundButton label="Acercar" onClick={() => globe.current?.zoom(0.7)}>
            <AddIcon fontSize="small" />
          </RoundButton>
          <RoundButton label="Alejar" onClick={() => globe.current?.zoom(1.4)}>
            <RemoveIcon fontSize="small" />
          </RoundButton>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ position: 'absolute', right: 12, bottom: 12, zIndex: 1 }}>
          {[
            { label: 'Pedidos', color: COLORS.orders },
            { label: 'Visitantes en este momento', color: COLORS.visitors },
          ].map((l) => (
            <Stack key={l.label} direction="row" spacing={0.75} sx={{ alignItems: 'center', px: 1.25, py: 0.5, borderRadius: 4, bgcolor: 'background.paper', boxShadow: theme.shadows[1] }}>
              <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: l.color }} />
              <Typography variant="caption">{l.label}</Typography>
            </Stack>
          ))}
        </Stack>
      </Box>
    </Box>
  );
}

/** "$" de USD, "S/" de PEN… (el símbolo corto de la moneda). */
function currencySymbol(currency: string): string {
  return new Intl.NumberFormat('es', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '';
}

function Metric({ label, value, series }: { label: string; value: string; series?: number[] }) {
  return (
    <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {label}
        </Typography>
        <Typography variant="h5" component="p">
          {value}
        </Typography>
      </Box>
      {series && (
        <Box sx={{ width: 150, flexShrink: 0 }} aria-hidden>
          <SparkLineChart data={series.length ? series : [0, 0]} height={36} color={COLORS.visitors} curve="natural" />
        </Box>
      )}
    </Stack>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" aria-label={title}>
      <Typography variant="body2" component="h2" sx={{ color: 'text.secondary', mb: 1.5 }}>
        {title}
      </Typography>
      {children}
    </Box>
  );
}

/** Tarjeta gris redondeada (como "Clientes nuevos vs habituales" en Shopify). */
function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" aria-label={title} sx={{ p: 2, borderRadius: 4, bgcolor: 'action.hover', minHeight: 180, display: 'flex', flexDirection: 'column' }}>
      <Typography variant="body2" component="h2" sx={{ color: 'text.secondary', mb: 1 }}>
        {title}
      </Typography>
      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column' }}>{children}</Box>
    </Box>
  );
}

function RoundButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip title={label}>
      <IconButton aria-label={label} size="small" onClick={onClick} sx={{ bgcolor: 'background.paper', boxShadow: 1, '&:hover': { bgcolor: 'background.paper' } }}>
        {children}
      </IconButton>
    </Tooltip>
  );
}

