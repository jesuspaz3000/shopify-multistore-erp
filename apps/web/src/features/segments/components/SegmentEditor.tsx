'use client';

import {
  analyzeSegmentQuery,
  describeSegmentQuery,
  SEGMENT_ATTRIBUTES,
  SEGMENT_NAME_MAX,
  type SegmentPreviewResponse,
  type SegmentResponse,
  type ShopOptionResponse,
} from '@erp/contracts';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import HelpOutlineIcon from '@mui/icons-material/HelpCenterOutlined';
import PlayArrowOutlinedIcon from '@mui/icons-material/PlayArrowOutlined';
import ReplayIcon from '@mui/icons-material/Replay';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import { languageName } from '@/features/customers/customer-labels';
import { SHOPIFY_PUSH_LABELS, useRefreshWhile } from '@/features/shops/shopify-push';
import { countryName } from '@/lib/countries';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createSegment, deleteSegments, duplicateSegment, previewSegment, retrySegmentPush, updateSegment } from '../api/segments.api';
import { percentText } from '../segment-labels';
import QueryEditor from './QueryEditor';
import SegmentMembers from './SegmentMembers';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers/segments */
  listPath: string;
  /** /{tenant}/{shop}/customers */
  customersPath: string;
  /** null = segmento nuevo. */
  segment: SegmentResponse | null;
  /** Primer conteo (del servidor). */
  initialPreview: SegmentPreviewResponse | null;
  /** Tiendas conectadas donde se puede crear (vacío = no hay). */
  shops: Pick<ShopOptionResponse, 'id' | 'name'>[];
  /** Tienda elegida arriba (al crear, el segmento es de ella); null = "Todas las tiendas". */
  fixedShopId: number | null;
  canWrite: boolean;
};

const ERP_ONLY = 0;
const describeOptions = { countryName: (c: string) => countryName(c) || c, languageName };

/** Segmento como en Shopify: la consulta (con su descripción), cuántos clientes la cumplen y la lista de ellos. */
export default function SegmentEditor({ tenant, listPath, customersPath, segment, initialPreview, shops, fixedShopId, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [query, setQuery] = useState(segment?.query ?? '');
  const [name, setName] = useState(segment?.name ?? '');
  const [shopId, setShopId] = useState<number>(segment?.shop?.id ?? fixedShopId ?? ERP_ONLY);
  const [result, setResult] = useState<SegmentPreviewResponse | null>(initialPreview);
  const [loading, setLoading] = useState(false);
  const [syntax, setSyntax] = useState<{ message: string; start: number; end: number } | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [help, setHelp] = useState<HTMLElement | null>(null);
  const [useMenu, setUseMenu] = useState<HTMLElement | null>(null);
  const [moreMenu, setMoreMenu] = useState<HTMLElement | null>(null);
  const [nameDialog, setNameDialog] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<SegmentResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  useRefreshWhile(segment?.shopify?.status === 'pending');

  const isNew = !segment;
  const scopeShopId = shopId === ERP_ONLY ? null : shopId;
  const dirty = isNew ? query.trim() !== '' : query.trim() !== segment.query || name.trim() !== segment.name;
  const description = describeSegmentQuery(query, describeOptions);
  const sync = segment?.shopify ? SHOPIFY_PUSH_LABELS[segment.shopify.status] : null;

  const run = async (page = 1, q = query) => {
    const a = analyzeSegmentQuery(q);
    if (!a.ok) {
      setSyntax({ message: a.error, start: a.start, end: a.end });
      return;
    }
    setSyntax(null);
    setLoading(true);
    try {
      setResult(await previewSegment(tenant, { query: q, shopId: scopeShopId, page }));
    } catch (e) {
      notify(e instanceof ApiError ? e.message : 'No se pudo ejecutar la consulta', 'error');
    } finally {
      setLoading(false);
    }
  };

  /** Guarda (o abre el diálogo del nombre si es nuevo). */
  const save = async (newName = name) => {
    const a = analyzeSegmentQuery(query);
    if (!a.ok) {
      setSyntax({ message: a.error, start: a.start, end: a.end });
      setNameDialog(false);
      return;
    }
    if (isNew && !nameDialog) {
      setNameDraft(name);
      setSaveError(null);
      setNameDialog(true);
      return;
    }
    setBusy(true);
    setSaveError(null);
    try {
      if (isNew) {
        const created = await createSegment(tenant, { name: newName.trim(), query: query.trim(), shopId: scopeShopId });
        notify('Segmento creado');
        // Next guarda la página anterior oculta: el diálogo (en un portal) quedaría abierto encima.
        setNameDialog(false);
        router.push(`${listPath}/${created.id}`);
      } else {
        await updateSegment(tenant, segment.id, { name: newName.trim(), query: query.trim(), version: segment.version });
        notify('Segmento guardado');
        setNameDialog(false);
        router.refresh();
      }
    } catch (e) {
      const message = e instanceof ApiError ? e.message : 'No se pudo guardar';
      if (nameDialog) setSaveError(message);
      else notify(message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const act = async (what: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await what();
    } catch (e) {
      notify(e instanceof ApiError ? e.message : failure, 'error');
    } finally {
      setBusy(false);
    }
  };

  const insertExample = (example: string) => {
    setHelp(null);
    setQuery((q) => (q.trim() ? `${q.trimEnd()}\nAND ${example}` : example));
  };

  const stats = result?.stats;

  return (
    <Stack spacing={2}>
      {/* Encabezado */}
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <LinkButton href={listPath} aria-label="Volver a segmentos" variant="outlined" sx={{ minWidth: 0, px: 1, borderRadius: 2 }}>
          <ArrowBackIcon fontSize="small" />
        </LinkButton>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flex: '1 1 240px', minWidth: 0 }}>
          <GroupsOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
          <TextLink href={listPath} variant="body2" sx={{ color: 'text.secondary' }}>
            Segmentos
          </TextLink>
          <Typography sx={{ color: 'text.disabled' }}>/</Typography>
          <Typography variant="subtitle1" component="h1" noWrap sx={{ fontWeight: 600 }}>
            {segment?.name ?? 'Nuevo segmento'}
          </Typography>
          {sync && (
            <Tooltip title={segment?.shopify?.message ?? sync.help(`del segmento`)}>
              <Chip size="small" label={sync.label} color={sync.color} variant="outlined" />
            </Tooltip>
          )}
        </Stack>
        <Stack direction="row" sx={{ gap: 1, flexWrap: 'wrap' }}>
          {segment && canWrite && (
            <Button
              variant="outlined"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  const copy = await duplicateSegment(tenant, segment.id);
                  notify('Segmento duplicado');
                  router.push(`${listPath}/${copy.id}`);
                }, 'No se pudo duplicar')
              }
            >
              Duplicar
            </Button>
          )}
          {segment && (
            <>
              <Button variant="outlined" endIcon={<ExpandMoreIcon />} onClick={(e) => setUseMenu(e.currentTarget)}>
                Usar segmento
              </Button>
              <Menu anchorEl={useMenu} open={!!useMenu} onClose={() => setUseMenu(null)}>
                <MenuItem disabled>Crear campaña de marketing (próximamente)</MenuItem>
                <MenuItem disabled>Crear descuento para el segmento (próximamente)</MenuItem>
              </Menu>
            </>
          )}
          {segment && canWrite && (
            <>
              <Button variant="outlined" endIcon={<ExpandMoreIcon />} onClick={(e) => setMoreMenu(e.currentTarget)}>
                Más acciones
              </Button>
              <Menu anchorEl={moreMenu} open={!!moreMenu} onClose={() => setMoreMenu(null)}>
                <MenuItem
                  onClick={() => {
                    setMoreMenu(null);
                    setNameDraft(name);
                    setSaveError(null);
                    setNameDialog(true);
                  }}
                >
                  Cambiar nombre
                </MenuItem>
                <MenuItem
                  sx={{ color: 'error.main' }}
                  onClick={() => {
                    setMoreMenu(null);
                    setConfirmDelete(segment);
                  }}
                >
                  Eliminar segmento
                </MenuItem>
              </Menu>
            </>
          )}
          {canWrite && dirty && !isNew && (
            <Button
              variant="text"
              disabled={busy}
              onClick={() => {
                setQuery(segment.query);
                setName(segment.name);
                setSyntax(null);
              }}
            >
              Descartar
            </Button>
          )}
          {canWrite && (
            <Button variant="contained" disabled={!dirty || busy} loading={busy && !nameDialog} onClick={() => void save()}>
              Guardar segmento
            </Button>
          )}
        </Stack>
      </Stack>

      {segment?.shopify?.status === 'error' && (
        <Alert
          severity="error"
          action={
            canWrite && (
              <Button
                color="inherit"
                size="small"
                startIcon={<ReplayIcon />}
                disabled={busy}
                onClick={() =>
                  void act(async () => {
                    await retrySegmentPush(tenant, segment.id);
                    router.refresh();
                  }, 'No se pudo reintentar')
                }
              >
                Reintentar
              </Button>
            )
          }
        >
          Shopify no aceptó el segmento: {segment.shopify.message}
        </Alert>
      )}

      {isNew && !fixedShopId && (
        <TextField
          select
          label="Tienda"
          value={shopId}
          onChange={(e) => setShopId(Number(e.target.value))}
          size="small"
          sx={{ maxWidth: 360 }}
          helperText={shopId === ERP_ONLY ? 'Solo en el ERP: cuenta los clientes de todas tus tiendas y no se envía a Shopify.' : 'Se crea también en esta tienda de Shopify.'}
        >
          <MenuItem value={ERP_ONLY}>Solo en el ERP (todas las tiendas)</MenuItem>
          {shops.map((s) => (
            <MenuItem key={s.id} value={s.id}>
              {s.name}
            </MenuItem>
          ))}
        </TextField>
      )}

      {/* Consulta */}
      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
        <Stack direction="row" sx={{ alignItems: 'center', px: 2, py: 1.25, gap: 2, flexWrap: 'wrap' }}>
          <Stack direction="row" divider={<Divider orientation="vertical" flexItem />} spacing={2} sx={{ flex: 1, alignItems: 'center', minWidth: 'max-content' }}>
            <Typography variant="body2" aria-live="polite" sx={{ whiteSpace: 'nowrap' }}>
              <b>{stats ? stats.count.toLocaleString('es') : '—'}</b> {stats?.count === 1 ? 'cliente' : 'clientes'}
            </Typography>
            <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>
              <b>{stats ? percentText(stats.percent) : '— %'}</b> de la clientela
            </Typography>
          </Stack>
          <Tooltip title="Filtros disponibles">
            <IconButton size="small" aria-label="Filtros disponibles" onClick={(e) => setHelp(e.currentTarget)}>
              <HelpOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Button size="small" variant="outlined" startIcon={<PlayArrowOutlinedIcon />} disabled={loading} onClick={() => void run()}>
            Ejecutar
          </Button>
          <IconButton size="small" aria-label={collapsed ? 'Mostrar consulta' : 'Ocultar consulta'} onClick={() => setCollapsed((c) => !c)}>
            <ExpandMoreIcon fontSize="small" sx={{ transform: collapsed ? 'none' : 'rotate(180deg)', transition: 'transform .2s' }} />
          </IconButton>
        </Stack>
        {!collapsed && (
          <Box sx={{ px: 2, pb: 2 }}>
            {description && (
              <Typography variant="body2" sx={{ borderLeft: 3, borderColor: 'divider', pl: 1.5, mb: 1.5, color: 'text.secondary' }}>
                {description}
              </Typography>
            )}
            <QueryEditor value={query} onChange={setQuery} onRun={() => void run()} error={syntax} readOnly={!canWrite} />
            {syntax ? (
              <Typography role="alert" variant="body2" sx={{ color: 'error.main', mt: 1 }}>
                {syntax.message}
              </Typography>
            ) : (
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
                Ctrl + Enter para ejecutar esta consulta
              </Typography>
            )}
            {result?.message && !result.stats && !syntax && (
              <Alert severity="info" sx={{ mt: 1.5 }}>
                {result.message}
              </Alert>
            )}
          </Box>
        )}
      </Paper>

      <SegmentMembers customersPath={customersPath} result={result} loading={loading} onPage={(p) => void run(p)} />

      {/* Ayuda: filtros disponibles */}
      <Popover
        open={!!help}
        anchorEl={help}
        onClose={() => setHelp(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <List dense sx={{ width: 380, maxHeight: 420, overflowY: 'auto' }} aria-label="Filtros disponibles">
          {[true, false].map((erp) => [
            <ListSubheader key={String(erp)}>{erp ? 'El ERP cuenta los clientes' : 'Solo los cuenta Shopify (pedidos, carritos…)'}</ListSubheader>,
            ...SEGMENT_ATTRIBUTES.filter((a) => a.erp === erp).map((a) => (
              <ListItemButton key={a.name} onClick={() => insertExample(a.example)} disabled={!canWrite}>
                <ListItemText
                  primary={a.label}
                  secondary={a.example}
                  slotProps={{ secondary: { sx: { fontFamily: 'ui-monospace, Menlo, Consolas, monospace', fontSize: 12 } } }}
                />
              </ListItemButton>
            )),
          ])}
        </List>
      </Popover>

      {/* Nombre (al crear o al renombrar) */}
      <Dialog open={nameDialog} onClose={() => !busy && setNameDialog(false)} fullWidth maxWidth="xs">
        <DialogTitle>{isNew ? 'Guardar segmento' : 'Cambiar nombre'}</DialogTitle>
        <DialogContent>
          {saveError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {saveError}
            </Alert>
          )}
          <TextField
            label="Nombre del segmento"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && nameDraft.trim()) {
                setName(nameDraft);
                void save(nameDraft);
              }
            }}
            fullWidth
            autoFocus
            margin="dense"
            slotProps={{ htmlInput: { maxLength: SEGMENT_NAME_MAX } }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNameDialog(false)} disabled={busy}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            disabled={!nameDraft.trim()}
            loading={busy}
            onClick={() => {
              setName(nameDraft);
              void save(nameDraft);
            }}
          >
            Guardar
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        item={confirmDelete}
        title={(s) => `¿Eliminar el segmento "${s.name}"?`}
        description={(s) => (s.shop ? 'También se eliminará en su tienda Shopify. Los clientes no se eliminan.' : 'Los clientes no se eliminan.')}
        confirmLabel="Eliminar"
        busy={busy}
        onConfirm={(s) =>
          void act(async () => {
            await deleteSegments(tenant, [s.id]);
            notify('Segmento eliminado');
            setConfirmDelete(null);
            router.push(listPath);
          }, 'No se pudo eliminar')
        }
        onCancel={() => setConfirmDelete(null)}
      />
    </Stack>
  );
}
