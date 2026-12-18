'use client';

import {
  type ExplorationDetail,
  getShopifyqlClause,
  getShopifyqlList,
  getShopifyqlPeriod,
  getShopifyqlVisualize,
  prettyShopifyql,
  REPORT_CATEGORY_LABELS,
  type ReportCategory,
  type ReportResult,
  SHOPIFYQL_PERIOD_PRESETS,
  setShopifyqlClauses,
  setShopifyqlCurrency,
  setShopifyqlPeriod,
  setShopifyqlVisualize,
  shopifyqlFieldLabel,
  shopifyqlItemName,
} from '@erp/contracts';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AutorenewIcon from '@mui/icons-material/Autorenew';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DriveFileRenameOutlineIcon from '@mui/icons-material/DriveFileRenameOutline';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import TuneIcon from '@mui/icons-material/Tune';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Breadcrumbs from '@mui/material/Breadcrumbs';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import ListItemIcon from '@mui/material/ListItemIcon';
import ListItemText from '@mui/material/ListItemText';
import MuiLink from '@mui/material/Link';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createExploration, deleteExploration, pinReport, runExploration, updateExploration } from '../api/reports.api';
import { formatDateRange, isoDate, matchPreset, resolveCompare, resolvePeriod, todayIn } from '../report-dates';
import { csvFileName, toCsv } from '../report-format';
import CurrencyPicker from './CurrencyPicker';
import ReportControls from './ReportControls';
import ReportResultView from './ReportResultView';
import ShopifyqlEditor, { useQueryHistory } from './ShopifyqlEditor';

type Props = {
  tenant: string;
  /** /{tenant}/{shop} */
  basePath: string;
  /** "all" o el handle de la tienda de la URL. */
  shopSegment: string;
  /** Con "Todas las tiendas": la tienda elegida (?store). */
  store: string | undefined;
  mode: 'report' | 'exploration' | 'new';
  /** Clave del informe de la URL (para fijarlo aunque no se haya podido ejecutar). */
  reportKey?: string;
  result: ReportResult | null;
  error: string | null;
  /** Exploración guardada (mode = exploration). */
  exploration?: ExplorationDetail | null;
  /** Nombre y categoría del informe aunque no se haya podido ejecutar. */
  meta?: { name: string; category: ReportCategory; createdBy?: string } | null;
  /** Exploración nueva a partir de otro informe (?q, ?name). */
  initialQuery?: string;
  initialName?: string;
};

/** Con lo que abre una exploración nueva (como en Shopify: ventas de los últimos 30 días). */
const NEW_QUERY = prettyShopifyql('FROM sales SHOW total_sales TIMESERIES day WITH TOTALS SINCE startOfDay(-30d) UNTIL today COMPARE TO previous_period');
const AUTO_REFRESH_MS = 60_000;
const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();
/** La consulta sin VISUALIZE: si solo cambia el gráfico no hace falta volver a pedir los datos. */
const dataPart = (q: string) => prettyShopifyql(setShopifyqlVisualize(q, null));

/** Un informe como en Shopify: la consulta ShopifyQL es la fuente; los chips y Controles la reescriben y se vuelve a ejecutar. */
export default function ReportPage({ tenant, basePath, shopSegment, store, mode, reportKey, result: initialResult, error: initialError, exploration, meta, initialQuery, initialName }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const savedQuery = exploration?.query ?? initialResult?.query ?? '';
  const history = useQueryHistory(savedQuery || initialQuery || (mode === 'new' ? NEW_QUERY : ''));
  const query = history.value;
  const [result, setResult] = useState(initialResult);
  const [ranQuery, setRanQuery] = useState(initialResult?.query ?? '');
  const [error, setError] = useState(initialError);
  const [running, setRunning] = useState(false);
  const [pinned, setPinned] = useState(initialResult?.pinned ?? false);
  const [shop, setShop] = useState(store);
  const [panelOpen, setPanelOpen] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);
  const [cumulative, setCumulative] = useState(false);
  const [menus, setMenus] = useState<{ kind: 'period' | 'compare' | 'shop' | 'more'; anchor: HTMLElement } | null>(null);
  const [customOpen, setCustomOpen] = useState(false);
  const [saveAs, setSaveAs] = useState<'create' | 'rename' | null>(null);
  const [deleting, setDeleting] = useState<ExplorationDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Al volver a esta página (o cambiar de informe) llega otro resultado del servidor.
  const [seen, setSeen] = useState(initialResult);
  if (initialResult !== seen) {
    setSeen(initialResult);
    setResult(initialResult);
    setRanQuery(initialResult?.query ?? '');
    setError(initialError);
    setPinned(initialResult?.pinned ?? false);
    history.reset(exploration?.query ?? initialResult?.query ?? '');
  }

  const listHref = `${basePath}/reports/list`;
  const key = mode === 'exploration' ? exploration?.key : mode === 'report' ? (result?.key ?? reportKey) : undefined;
  const name = mode === 'exploration' ? (exploration?.name ?? 'Exploración') : mode === 'new' ? 'Exploración' : (result?.name ?? meta?.name ?? 'Informe');
  const category = mode === 'report' ? (result?.category ?? meta?.category ?? null) : 'custom';
  const createdBy = mode === 'exploration' ? exploration?.createdBy : mode === 'report' ? 'Shopify' : null;
  const canEdit = mode === 'exploration' && !!exploration?.canEdit;
  const dirty = !same(query, savedQuery);

  const run = async (q = query, shopHandle = shop) => {
    if (!q.trim()) return;
    setRunning(true);
    setError(null);
    try {
      const r = await runExploration(tenant, q, shopSegment === 'all' ? shopHandle : shopSegment);
      setResult({ ...r, key: key ?? null, name, category: category ?? 'custom', kind: mode === 'report' ? 'shopify' : 'exploration', createdBy: createdBy ?? '', pinned });
      setRanQuery(q);
    } catch (e) {
      setError(e instanceof ApiError ? (e.fieldErrors.query ?? e.message) : 'No se pudo ejecutar la consulta');
    } finally {
      setRunning(false);
    }
  };
  /** Cambio desde los chips o Controles: queda en el historial y, si cambia los datos, se ejecuta. */
  const apply = (q: string, rerun = true) => {
    history.set(q);
    if (rerun && !same(dataPart(q), dataPart(ranQuery))) void run(q);
  };

  // Exploración nueva: se ejecuta al abrir (la de por defecto o la que viene de otro informe).
  const autoRun = useRef(mode === 'new');
  const runOnOpen = useEffectEvent(() => void run());
  useEffect(() => {
    if (!autoRun.current) return;
    autoRun.current = false;
    runOnOpen();
  }, []);

  // Actualización automática: la última consulta ejecutada, cada minuto, con la pestaña visible.
  const refresh = useEffectEvent(() => {
    if (!running && ranQuery && document.visibilityState === 'visible') void run(ranQuery);
  });
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(refresh, AUTO_REFRESH_MS);
    return () => clearInterval(id);
  }, [autoRefresh]);

  // ---------- lo que muestran los chips ----------
  const dataset = (getShopifyqlClause(query, 'FROM') ?? '').trim().split(/\s/)[0]?.toLowerCase() ?? '';
  const hasPeriod = dataset !== 'customers';
  const period = getShopifyqlPeriod(query);
  const compare = getShopifyqlClause(query, 'COMPARE TO');
  const today = todayIn(result?.timezone ?? null, new Date(result?.ranAt ?? 0));
  const range = result ? resolvePeriod(period, today) : null;
  const compareRange = result ? resolveCompare(compare, range, today) : null;
  const preset = matchPreset(period);
  const periodLabel = preset?.label ?? (range ? formatDateRange(range) : period ? ('during' in period ? period.during : `${period.since} – ${period.until ?? 'today'}`) : 'Sin periodo');
  const compareLabel = !compare ? 'Sin comparación' : compareRange ? formatDateRange(compareRange) : /^previous_year/i.test(compare) ? 'Año anterior' : 'Periodo anterior';

  // El gráfico sigue al VISUALIZE del editor si los datos no cambiaron (no hace falta ejecutar).
  const vizSource = same(dataPart(query), dataPart(ranQuery)) ? query : ranQuery;
  const viz = getShopifyqlVisualize(vizSource);
  const ranMetrics = getShopifyqlList(ranQuery, 'SHOW').map(shopifyqlItemName);
  const showNames = getShopifyqlList(query, 'SHOW').map(shopifyqlItemName);
  const summary = showNames.length ? `${shopifyqlFieldLabel(showNames[0]!)}${showNames.length > 1 ? ` + ${showNames.length - 1} ${showNames.length === 2 ? 'métrica' : 'métricas'}` : ''}` : 'Consulta ShopifyQL';

  const setPreset = (p: (typeof SHOPIFYQL_PERIOD_PRESETS)[number]) => {
    setMenus(null);
    let q = setShopifyqlPeriod(query, { since: p.since, until: p.until });
    const ts = getShopifyqlClause(q, 'TIMESERIES')?.toLowerCase();
    const oneDay = p.key === 'today' || p.key === 'yesterday';
    if (ts === 'day' && oneDay) q = setShopifyqlClauses(q, { TIMESERIES: 'hour' });
    if (ts === 'hour' && !oneDay) q = setShopifyqlClauses(q, { TIMESERIES: 'day' });
    apply(q);
  };
  const setCompare = (value: string | null) => {
    setMenus(null);
    apply(setShopifyqlClauses(query, { 'COMPARE TO': value }));
  };

  const togglePin = async () => {
    if (!key) return;
    const next = !pinned;
    setPinned(next);
    try {
      await pinReport(tenant, key, next);
    } catch (e) {
      setPinned(!next);
      notify(e instanceof ApiError ? e.message : 'No se pudo fijar el informe', 'error');
    }
  };
  const save = async () => {
    if (!exploration) return;
    setBusy(true);
    try {
      await updateExploration(tenant, exploration.key, { name: exploration.name, query });
      notify('Informe guardado');
      router.refresh();
    } catch (e) {
      notify(e instanceof ApiError ? (e.fieldErrors.query ?? e.message) : 'No se pudo guardar', 'error');
    } finally {
      setBusy(false);
    }
  };
  const remove = async (item: ExplorationDetail) => {
    setBusy(true);
    setDeleteError(null);
    try {
      await deleteExploration(tenant, item.key);
      notify('Informe eliminado');
      router.push(listHref);
      router.refresh();
    } catch (e) {
      setDeleteError(e instanceof ApiError ? e.message : 'No se pudo eliminar');
      setBusy(false);
    }
  };
  const exportCsv = () => {
    setMenus(null);
    if (!result) return;
    const url = URL.createObjectURL(new Blob([toCsv(result)], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: csvFileName(name, result.ranAt) }).click();
    URL.revokeObjectURL(url);
  };
  const toggleControls = () => {
    if (window.matchMedia('(min-width: 1200px)').matches) setPanelOpen((o) => !o);
    else setDrawerOpen(true);
  };

  const shops = result?.shops ?? [];
  const chip = { size: 'small' as const, variant: 'outlined' as const, color: 'inherit' as const, sx: { borderRadius: 5, textTransform: 'none', fontWeight: 500, borderColor: 'divider' } };
  const controls = <ReportControls query={query} onChange={(q, rerun) => apply(q, rerun)} cumulative={cumulative} onCumulative={setCumulative} />;

  return (
    <Stack spacing={1.5}>
      {/* Cabecera: Informes / nombre, actualización automática, guardar y más acciones. */}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 1 }}>
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', minWidth: 0 }}>
          <Tooltip title="Volver a Informes">
            <IconButton component={Link} href={listHref} aria-label="Volver a Informes" size="small">
              <ArrowBackIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Breadcrumbs aria-label="Ruta" sx={{ minWidth: 0, '& ol': { flexWrap: 'nowrap' } }}>
            <MuiLink component={Link} href={listHref} underline="hover" color="text.secondary" variant="body2">
              Informes
            </MuiLink>
            <Typography component="h1" variant="body1" sx={{ fontWeight: 600 }} noWrap>
              {name}
            </Typography>
          </Breadcrumbs>
          {category && (
            <Tooltip title={`${REPORT_CATEGORY_LABELS[category]}${createdBy ? ` · Creado por ${createdBy}` : ''}`}>
              <InfoOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} aria-label={`Categoría: ${REPORT_CATEGORY_LABELS[category]}`} />
            </Tooltip>
          )}
          {pinned && <PushPinIcon fontSize="small" sx={{ color: 'text.secondary' }} aria-label="Fijado" />}
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Tooltip title={autoRefresh ? 'Se vuelve a ejecutar cada minuto. Pulsa para desactivar.' : 'Volver a ejecutar cada minuto'}>
            <Button
              {...chip}
              startIcon={<AutorenewIcon />}
              onClick={() => setAutoRefresh((a) => !a)}
              aria-pressed={autoRefresh}
              aria-label={autoRefresh ? 'Actualización automática activada' : 'Activar actualización automática'}
              color={autoRefresh ? 'primary' : 'inherit'}
              sx={{ ...chip.sx, minWidth: 0, '& .MuiButton-startIcon': { mr: { xs: 0, md: 1 } } }}
            >
              <Box component="span" sx={{ display: { xs: 'none', md: 'inline' } }}>
                {autoRefresh ? 'Actualización automática activada' : 'Activar actualización automática'}
              </Box>
            </Button>
          </Tooltip>
          {(mode === 'new' || (mode === 'report' && dirty)) && (
            <Button size="small" variant="contained" startIcon={<SaveOutlinedIcon />} onClick={() => setSaveAs('create')} disabled={!query.trim()}>
              Guardar
            </Button>
          )}
          {canEdit && dirty && (
            <Button size="small" variant="contained" startIcon={<SaveOutlinedIcon />} onClick={() => void save()} loading={busy} disabled={!query.trim()}>
              Guardar
            </Button>
          )}
          <Tooltip title="Más acciones">
            <IconButton size="small" aria-label="Más acciones" onClick={(e) => setMenus({ kind: 'more', anchor: e.currentTarget })}>
              <MoreHorizIcon />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      {/* Chips: periodo, comparación, moneda (y tienda con "Todas las tiendas"); a la derecha, Controles. */}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        {hasPeriod && (
          <Button {...chip} startIcon={<CalendarTodayOutlinedIcon />} endIcon={<ExpandMoreIcon />} onClick={(e) => setMenus({ kind: 'period', anchor: e.currentTarget })} aria-label={`Periodo: ${periodLabel}`}>
            {periodLabel}
          </Button>
        )}
        {hasPeriod && (
          <Button {...chip} startIcon={<CompareArrowsIcon />} endIcon={<ExpandMoreIcon />} onClick={(e) => setMenus({ kind: 'compare', anchor: e.currentTarget })} aria-label={`Comparación: ${compareLabel}`}>
            {compareLabel}
          </Button>
        )}
        {result && (
          <CurrencyPicker value={result.currency} shopCurrency={result.shopCurrency} onChange={(code) => apply(setShopifyqlCurrency(query, code === result.shopCurrency ? null : code))} />
        )}
        {shopSegment === 'all' && shops.length > 1 && result && (
          <Button {...chip} startIcon={<StorefrontOutlinedIcon />} endIcon={<ExpandMoreIcon />} onClick={(e) => setMenus({ kind: 'shop', anchor: e.currentTarget })} aria-label={`Tienda: ${result.shop.name}`}>
            {result.shop.name}
          </Button>
        )}
        <Box sx={{ flex: 1 }} />
        <Button {...chip} startIcon={<TuneIcon />} onClick={toggleControls} aria-pressed={panelOpen} aria-label="Controles">
          Controles
        </Button>
      </Stack>

      <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: panelOpen ? 'minmax(0, 1fr) 280px' : 'minmax(0, 1fr)' } }}>
        <Stack spacing={2} sx={{ minWidth: 0 }}>
          <ShopifyqlEditor history={history} onRun={() => void run()} running={running} status={error ? 'error' : result ? 'ok' : null} summary={summary} />
          {running && <LinearProgress aria-label="Cargando el informe" />}
          {error && (
            <Alert severity="error" sx={{ whiteSpace: 'pre-line' }}>
              {error}
            </Alert>
          )}
          {result?.warnings.map((w) => (
            <Alert key={w} severity="warning">
              {w}
            </Alert>
          ))}
          {result && (
            <ReportResultView
              result={{ ...result, name }}
              viz={{ metrics: viz?.metrics.length ? viz.metrics : ranMetrics.slice(0, 1), type: viz?.type ?? null }}
              cumulative={cumulative}
              labels={{ current: range ? formatDateRange(range) : null, previous: compareRange ? formatDateRange(compareRange) : null }}
            />
          )}
        </Stack>
        {panelOpen && (
          <Paper variant="outlined" sx={{ borderRadius: 3, display: { xs: 'none', lg: 'block' }, position: 'sticky', top: 16 }} component="aside" aria-label="Controles">
            {controls}
          </Paper>
        )}
      </Box>

      <Drawer anchor="right" open={drawerOpen} onClose={() => setDrawerOpen(false)} slotProps={{ paper: { sx: { width: 300, maxWidth: '90vw' } } }}>
        <Typography variant="subtitle1" sx={{ fontWeight: 600, px: 2, pt: 2 }}>
          Controles
        </Typography>
        {controls}
      </Drawer>

      {/* Menús de los chips */}
      <Menu anchorEl={menus?.anchor} open={menus?.kind === 'period'} onClose={() => setMenus(null)} slotProps={{ paper: { sx: { maxHeight: 420 } } }}>
        {SHOPIFYQL_PERIOD_PRESETS.map((p) => (
          <MenuItem key={p.key} selected={p.key === preset?.key} onClick={() => setPreset(p)}>
            {p.label}
          </MenuItem>
        ))}
        <Divider />
        <MenuItem
          selected={!!period && !preset}
          onClick={() => {
            setMenus(null);
            setCustomOpen(true);
          }}
        >
          Personalizado…
        </MenuItem>
      </Menu>
      <Menu anchorEl={menus?.anchor} open={menus?.kind === 'compare'} onClose={() => setMenus(null)}>
        <MenuItem selected={!compare} onClick={() => setCompare(null)}>
          Sin comparación
        </MenuItem>
        <MenuItem selected={!!compare && /^previous_period$/i.test(compare)} onClick={() => setCompare('previous_period')}>
          <ListItemText primary="Periodo anterior" secondary={range ? formatDateRange(resolveCompare('previous_period', range, today)!) : null} />
        </MenuItem>
        <MenuItem selected={!!compare && /^previous_year/i.test(compare)} onClick={() => setCompare('previous_year')}>
          <ListItemText primary="Año anterior" secondary={range ? formatDateRange(resolveCompare('previous_year', range, today)!) : null} />
        </MenuItem>
      </Menu>
      <Menu anchorEl={menus?.anchor} open={menus?.kind === 'shop'} onClose={() => setMenus(null)}>
        {shops.map((s) => (
          <MenuItem
            key={s.id}
            selected={s.id === result?.shop.id}
            onClick={() => {
              setMenus(null);
              setShop(s.handle);
              void run(query, s.handle);
            }}
          >
            {s.name}
          </MenuItem>
        ))}
      </Menu>
      <Menu anchorEl={menus?.anchor} open={menus?.kind === 'more'} onClose={() => setMenus(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        {key && (
          <MenuItem
            onClick={() => {
              setMenus(null);
              void togglePin();
            }}
          >
            <ListItemIcon>{pinned ? <PushPinIcon fontSize="small" /> : <PushPinOutlinedIcon fontSize="small" />}</ListItemIcon>
            {pinned ? 'Desfijar' : 'Fijar en Informes'}
          </MenuItem>
        )}
        <MenuItem
          disabled={!query.trim()}
          onClick={() => {
            setMenus(null);
            setSaveAs('create');
          }}
        >
          <ListItemIcon>
            <SaveOutlinedIcon fontSize="small" />
          </ListItemIcon>
          Guardar como…
        </MenuItem>
        {canEdit && (
          <MenuItem
            onClick={() => {
              setMenus(null);
              setSaveAs('rename');
            }}
          >
            <ListItemIcon>
              <DriveFileRenameOutlineIcon fontSize="small" />
            </ListItemIcon>
            Cambiar nombre
          </MenuItem>
        )}
        <MenuItem disabled={!result} onClick={exportCsv}>
          <ListItemIcon>
            <FileDownloadOutlinedIcon fontSize="small" />
          </ListItemIcon>
          Exportar CSV
        </MenuItem>
        {canEdit && exploration && (
          <MenuItem
            sx={{ color: 'error.main' }}
            onClick={() => {
              setMenus(null);
              setDeleting(exploration);
            }}
          >
            <ListItemIcon sx={{ color: 'inherit' }}>
              <DeleteOutlineIcon fontSize="small" />
            </ListItemIcon>
            Eliminar
          </MenuItem>
        )}
      </Menu>

      <CustomPeriodDialog
        open={customOpen}
        initial={range}
        onClose={() => setCustomOpen(false)}
        onApply={(since, until) => {
          setCustomOpen(false);
          apply(setShopifyqlPeriod(query, { since, until }));
        }}
      />
      <SaveDialog
        open={!!saveAs}
        title={saveAs === 'rename' ? 'Cambiar nombre' : 'Guardar informe'}
        initialName={saveAs === 'rename' ? (exploration?.name ?? '') : mode === 'new' ? (initialName ?? '') : `${name} (copia)`}
        onClose={() => setSaveAs(null)}
        onSave={async (n) => {
          if (saveAs === 'rename' && exploration) {
            await updateExploration(tenant, exploration.key, { name: n, query: exploration.query });
            notify('Nombre cambiado');
            setSaveAs(null);
            router.refresh();
          } else {
            const { key: created } = await createExploration(tenant, { name: n, query });
            notify('Informe guardado');
            router.push(`${listHref}/${created}`);
          }
        }}
      />
      <ConfirmDialog
        item={deleting}
        title={(e) => `¿Eliminar “${e.name}”?`}
        description={() => 'Se quita de Informes para todo el equipo. No afecta a los datos de Shopify.'}
        busy={busy}
        error={deleteError}
        onConfirm={(e) => void remove(e)}
        onCancel={() => {
          setDeleting(null);
          setDeleteError(null);
        }}
      />
    </Stack>
  );
}

function CustomPeriodDialog({ open, initial, onClose, onApply }: { open: boolean; initial: { start: Date; end: Date } | null; onClose: () => void; onApply: (since: string, until: string) => void }) {
  const [since, setSince] = useState('');
  const [until, setUntil] = useState('');
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSince(initial ? isoDate(initial.start) : '');
      setUntil(initial ? isoDate(initial.end) : '');
    }
  }
  const invalid = !since || !until || since > until;
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <Box
        component="form"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          if (!invalid) onApply(since, until);
        }}
      >
        <DialogTitle>Periodo personalizado</DialogTitle>
        <DialogContent>
          <Stack direction="row" spacing={2} sx={{ mt: 1 }}>
            <TextField type="date" label="Desde" value={since} onChange={(e) => setSince(e.target.value)} fullWidth slotProps={{ inputLabel: { shrink: true } }} />
            <TextField
              type="date"
              label="Hasta"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
              fullWidth
              error={!!since && !!until && since > until}
              helperText={since && until && since > until ? 'Debe ser después de Desde' : ' '}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant="contained" disabled={invalid}>
            Aplicar
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

function SaveDialog({ open, title, initialName, onClose, onSave }: { open: boolean; title: string; initialName: string; onClose: () => void; onSave: (name: string) => Promise<void> }) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setName(initialName);
      setError(null);
    }
  }

  const submit = async () => {
    if (!name.trim()) return setError('Ponle un nombre');
    setSaving(true);
    setError(null);
    try {
      await onSave(name.trim());
    } catch (e) {
      setError(e instanceof ApiError ? (e.fieldErrors.name ?? e.fieldErrors.query ?? e.message) : 'No se pudo guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <Box
        component="form"
        onSubmit={(e: React.FormEvent) => {
          e.preventDefault();
          void submit();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            label="Nombre"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={!!error}
            helperText={error ?? 'Aparece en Informes como Personalizado, para todo el equipo.'}
            slotProps={{ htmlInput: { maxLength: 120 } }}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose} disabled={saving}>
            Cancelar
          </Button>
          <Button type="submit" variant="contained" loading={saving}>
            Guardar
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}
