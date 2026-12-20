'use client';

import { SYNC_QUEUE_LABELS, type SyncIssue, type SyncOverview, type SyncQueueSummary, type SyncShopStatus } from '@erp/contracts';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ReplayIcon from '@mui/icons-material/Replay';
import SyncIcon from '@mui/icons-material/Sync';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import TextLink from '@/components/ui/TextLink';
import { syncShopify } from '@/features/shops/api/shops.api';
import { useRefreshWhile } from '@/features/shops/shopify-push';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { discardSyncIssue, retryAllSync, retrySyncIssue } from '../api/sync.api';
import { entityPath, everyText, pollResultText, relativeTime, SYNC_WRITE_PERMISSION } from '../sync-labels';

type Props = {
  tenant: string;
  /** /{empresa}/{tienda}: base de los enlaces a las fichas. */
  shopPath: string;
  /** Tienda de la URL (undefined = todas). */
  shopHandle?: string;
  overview: SyncOverview;
  permissions: string[];
};

/** Página de sincronización: revisiones Shopify -> ERP, colas ERP -> Shopify y envíos con error. */
export default function SyncDashboard({ tenant, shopPath, shopHandle, overview, permissions }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  const [syncing, setSyncing] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState<SyncIssue | null>(null);
  const [discardError, setDiscardError] = useState<string | null>(null);

  const can = (p: string) => permissions.includes('*') || permissions.includes(p);
  const canWrite = (issue: Pick<SyncIssue, 'kind'>) => can(SYNC_WRITE_PERMISSION[issue.kind]);
  const sending = overview.queues.some((q) => q.pending + q.retrying > 0);
  const failedTotal = overview.queues.reduce((n, q) => n + (can(SYNC_WRITE_PERMISSION[q.kind]) ? q.failed : 0), 0);
  const single = overview.shops.length === 1;
  const time = (iso: string) => (hydrated ? relativeTime(iso) : '…');

  // Mientras hay envíos en cola, se refresca sola para mostrar cómo avanzan.
  useRefreshWhile(sending);

  const run = async (key: string, action: () => Promise<string>, fallback: string) => {
    setBusy(key);
    try {
      notify(await action());
      router.refresh();
    } catch (error) {
      notify(error instanceof ApiError ? error.message : fallback, 'error');
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async (shop: SyncShopStatus) => {
    setSyncing(shop.id);
    try {
      const result = await syncShopify(tenant, shop.id);
      notify(result.error ? `${shop.name}: ${result.error}` : `${shop.name}: ${pollResultText(result.result)}`, result.error ? 'error' : 'success');
      router.refresh();
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'No se pudo sincronizar', 'error');
    } finally {
      setSyncing(null);
    }
  };

  const discard = async (issue: SyncIssue) => {
    setBusy(`discard-${issue.kind}-${issue.id}`);
    setDiscardError(null);
    try {
      await discardSyncIssue(tenant, issue.kind, issue.id);
      setDiscarding(null);
      notify('Envío descartado');
      router.refresh();
    } catch (error) {
      setDiscardError(error instanceof ApiError ? error.message : 'No se pudo descartar');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 260px' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <SyncIcon sx={{ color: 'text.secondary' }} />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              Sincronización
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Cómo van los cambios entre el ERP y Shopify {single ? `en la tienda ${overview.shops[0].name}` : 'en tus tiendas'}
          </Typography>
        </Box>
        {failedTotal > 0 && (
          <Button
            variant="contained"
            startIcon={busy === 'all' ? <CircularProgress size={18} color="inherit" /> : <ReplayIcon />}
            disabled={busy !== null}
            onClick={() =>
              run(
                'all',
                async () => {
                  const { affected } = await retryAllSync(tenant, { shop: shopHandle });
                  return affected === 1 ? 'Se volverá a enviar 1 cambio' : `Se volverán a enviar ${affected} cambios`;
                },
                'No se pudo reintentar',
              )
            }
          >
            Reintentar todos ({failedTotal})
          </Button>
        )}
      </Stack>

      <Section
        title="Cambios traídos de Shopify"
        subtitle={
          overview.pollEveryMs > 0
            ? `El ERP revisa cada tienda ${everyText(overview.pollEveryMs)} y trae lo que cambió en productos, colecciones, stock y clientes.`
            : 'La revisión automática está apagada: usa Sincronizar ahora para traer los cambios.'
        }
      >
        {overview.shops.length === 0 ? (
          <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
            Aún no tienes tiendas.
          </Typography>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Tienda</TableCell>
                  <TableCell>Última revisión</TableCell>
                  <TableCell>Resultado</TableCell>
                  <TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {overview.shops.map((shop) => (
                  <TableRow key={shop.id}>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Typography variant="body2" sx={{ fontWeight: 500 }}>
                          {shop.name}
                        </Typography>
                        {!shop.connected && <Chip size="small" label="No conectada" />}
                      </Stack>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {shop.lastSync ? (
                        <Tooltip title={hydrated ? new Date(shop.lastSync.at).toLocaleString('es') : ''}>
                          <span>{time(shop.lastSync.at)}</span>
                        </Tooltip>
                      ) : (
                        <Typography variant="body2" component="span" sx={{ color: 'text.secondary' }}>
                          {shop.connected ? 'Pendiente' : '—'}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell>
                      {shop.lastSync?.error ? (
                        <Typography variant="body2" sx={{ color: 'error.main' }}>
                          No se pudo revisar: {shop.lastSync.error}
                        </Typography>
                      ) : shop.lastSync ? (
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                          {pollResultText(shop.lastSync.result)}
                        </Typography>
                      ) : (
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                          {shop.connected ? 'Se revisará en unos minutos' : 'Conéctala en Configuración → Tiendas'}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      {shop.connected && can('catalog:write') && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={syncing === shop.id ? <CircularProgress size={16} /> : <SyncIcon />}
                          disabled={syncing !== null}
                          onClick={() => syncNow(shop)}
                        >
                          Sincronizar ahora
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Section>

      <Section title="Cambios enviados a Shopify" subtitle="Lo que cambias en el ERP se envía a Shopify en segundos; si Shopify falla, se reintenta solo.">
        {overview.queues.length === 0 ? (
          <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
            Tu rol no permite ver los envíos.
          </Typography>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Tipo</TableCell>
                  <TableCell align="right">En cola</TableCell>
                  <TableCell align="right">Reintentando</TableCell>
                  <TableCell align="right">Con error</TableCell>
                  <TableCell align="right">Enviados (24 h)</TableCell>
                  <TableCell>Último envío</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {overview.queues.map((q) => (
                  <QueueRow key={q.kind} queue={q} time={time} />
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Section>

      <Section
        title="Envíos con error"
        subtitle="Cambios que Shopify no aceptó. Corrige el dato en su ficha y reintenta, o descártalo si ya no hace falta enviarlo."
      >
        {overview.issues.length === 0 ? (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', p: 2, color: 'success.main' }}>
            <CheckCircleOutlineIcon fontSize="small" />
            <Typography variant="body2">Todo al día: no hay envíos con error.</Typography>
          </Stack>
        ) : (
          <>
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>Tipo</TableCell>
                    <TableCell>Qué se envía</TableCell>
                    {!single && <TableCell>Tienda</TableCell>}
                    <TableCell>Error</TableCell>
                    <TableCell align="right" />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {overview.issues.map((issue) => {
                    const key = `${issue.kind}-${issue.id}`;
                    return (
                      <TableRow key={key} data-testid="sync-issue">
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <Chip size="small" variant="outlined" label={SYNC_QUEUE_LABELS[issue.kind]} />
                        </TableCell>
                        <TableCell sx={{ minWidth: 180 }}>
                          {issue.entity.id !== null && !issue.entity.deleted ? (
                            <TextLink href={entityPath(shopPath, issue.kind, issue.entity.id)} variant="body2">
                              {issue.entity.label}
                            </TextLink>
                          ) : (
                            <Typography variant="body2">
                              {issue.entity.label} <Box component="span" sx={{ color: 'text.secondary' }}>(eliminado)</Box>
                            </Typography>
                          )}
                          {issue.entity.detail && (
                            <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
                              {issue.entity.detail}
                            </Typography>
                          )}
                        </TableCell>
                        {!single && (
                          <TableCell sx={{ whiteSpace: 'nowrap' }}>
                            <Chip size="small" variant="outlined" label={issue.shop.name} />
                          </TableCell>
                        )}
                        <TableCell sx={{ minWidth: 220 }}>
                          <Typography variant="body2" sx={{ color: 'error.main', wordBreak: 'break-word' }}>
                            {issue.message}
                          </Typography>
                          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                            {issue.status === 'failed'
                              ? `Agotó los reintentos (${issue.attempts} intentos) · ${time(issue.updatedAt)}`
                              : `Intento ${issue.attempts}${issue.nextAttemptAt ? ` · se reintenta solo ${time(issue.nextAttemptAt)}` : ''}`}
                          </Typography>
                        </TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {canWrite(issue) && (
                            <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                              <Button
                                size="small"
                                startIcon={busy === `retry-${key}` ? <CircularProgress size={16} /> : <ReplayIcon />}
                                disabled={busy !== null}
                                onClick={() =>
                                  run(
                                    `retry-${key}`,
                                    async () => {
                                      await retrySyncIssue(tenant, issue.kind, issue.id);
                                      return `Se volverá a enviar: ${issue.entity.label}`;
                                    },
                                    'No se pudo reintentar',
                                  )
                                }
                              >
                                Reintentar
                              </Button>
                              <Button size="small" color="inherit" disabled={busy !== null} onClick={() => (setDiscardError(null), setDiscarding(issue))}>
                                Descartar
                              </Button>
                            </Stack>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            {overview.issuesTotal > overview.issues.length && (
              <Typography variant="caption" component="p" sx={{ color: 'text.secondary', p: 2 }}>
                Se muestran los {overview.issues.length} más recientes de {overview.issuesTotal}.
              </Typography>
            )}
          </>
        )}
      </Section>

      <Alert severity="info">
        Pedidos, borradores, descuentos, informes y estadísticas se leen y guardan directamente en Shopify: siempre están al día y no pasan por esta
        sincronización.
      </Alert>

      <ConfirmDialog
        item={discarding}
        title={() => '¿Descartar este envío?'}
        description={(issue) => (
          <>
            <strong>{issue.entity.label}</strong> no se enviará a {issue.shop.name}. Si vuelves a cambiarlo en el ERP, se enviará de nuevo.
          </>
        )}
        confirmLabel="Descartar envío"
        busy={busy?.startsWith('discard-') ?? false}
        error={discardError}
        onConfirm={discard}
        onCancel={() => setDiscarding(null)}
      />
    </Stack>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" component="section" aria-label={title}>
      <Box sx={{ px: 2, pt: 2, pb: 1 }}>
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {subtitle}
        </Typography>
      </Box>
      {children}
    </Paper>
  );
}

function QueueRow({ queue: q, time }: { queue: SyncQueueSummary; time: (iso: string) => string }) {
  const count = (n: number, color?: string) => (
    <Typography variant="body2" component="span" sx={{ color: n > 0 ? color : 'text.disabled', fontWeight: n > 0 && color ? 600 : undefined }}>
      {n}
    </Typography>
  );
  return (
    <TableRow data-testid={`sync-queue-${q.kind}`}>
      <TableCell>{SYNC_QUEUE_LABELS[q.kind]}</TableCell>
      <TableCell align="right">{count(q.pending, 'info.main')}</TableCell>
      <TableCell align="right">{count(q.retrying, 'warning.main')}</TableCell>
      <TableCell align="right">{count(q.failed, 'error.main')}</TableCell>
      <TableCell align="right">{count(q.sentLast24h)}</TableCell>
      <TableCell sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>{q.lastSentAt ? time(q.lastSentAt) : '—'}</TableCell>
    </TableRow>
  );
}
