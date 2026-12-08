'use client';

import type { AdjustmentResponse, Paginated, ShopifyPushStatus } from '@erp/contracts';
import ReplayIcon from '@mui/icons-material/Replay';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { retryShopifyPushes } from '../api/inventory.api';
import { REASON_LABELS } from '../inventory-labels';

type Props = { tenant: string; page: Paginated<AdjustmentResponse>; searchQuery?: string; canWrite: boolean };

const formatDate = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' });

const PUSH_LABELS: Record<ShopifyPushStatus, { label: string; color: 'success' | 'info' | 'error' | 'default'; help: string }> = {
  done: { label: 'Enviado', color: 'success', help: 'El cambio ya se aplicó en Shopify' },
  pending: { label: 'En cola', color: 'info', help: 'Se enviará a Shopify en unos segundos' },
  error: { label: 'Error', color: 'error', help: 'Shopify no aceptó el cambio' },
  skipped: { label: 'No aplica', color: 'default', help: 'No se envió' },
};

/** Kardex: cada movimiento de stock, el más reciente primero, con su envío a Shopify. */
export default function AdjustmentsTable({ tenant, page, searchQuery, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [retrying, setRetrying] = useState(false);
  const failed = page.items.some((a) => a.shopify?.status === 'error');

  const retry = async () => {
    setRetrying(true);
    try {
      const { retried } = await retryShopifyPushes(tenant);
      notify(retried ? `${retried} envío${retried === 1 ? '' : 's'} a Shopify vuelve${retried === 1 ? '' : 'n'} a la cola` : 'No hay envíos con error');
      router.refresh();
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'No se pudo reintentar', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const columns: Column<AdjustmentResponse>[] = [
    { key: 'date', header: 'Fecha', nowrap: true, render: (a) => formatDate(a.createdAt) },
    {
      key: 'product',
      header: 'Producto',
      minWidth: 200,
      render: (a) => (
        <>
          <Typography variant="body2" sx={{ fontWeight: 500 }}>
            {a.productTitle}
          </Typography>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {[a.variantTitle, a.sku].filter(Boolean).join(' · ') || '—'}
          </Typography>
        </>
      ),
    },
    { key: 'location', header: 'Bodega', render: (a) => a.locationName },
    {
      key: 'delta',
      header: 'Cambio',
      align: 'right',
      render: (a) => (
        <Typography variant="body2" sx={{ fontWeight: 600, color: a.delta > 0 ? 'success.main' : 'error.main' }}>
          {a.delta > 0 ? `+${a.delta}` : a.delta}
        </Typography>
      ),
    },
    { key: 'after', header: 'Quedó en', align: 'right', render: (a) => a.quantityAfter ?? '—' },
    {
      key: 'reason',
      header: 'Motivo',
      minWidth: 180,
      render: (a) => (
        <>
          <Typography variant="body2">{REASON_LABELS[a.reason] ?? a.reason}</Typography>
          {a.note && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {a.note}
            </Typography>
          )}
        </>
      ),
    },
    { key: 'user', header: 'Por', render: (a) => (a.source === 'SHOPIFY' ? 'Shopify' : (a.userName ?? '—')) },
    {
      key: 'shopify',
      header: (
        <Tooltip title="Envío del cambio a las tiendas Shopify que abastece la bodega">
          <span>Shopify</span>
        </Tooltip>
      ),
      render: (a) => {
        // Movimiento que vino de Shopify (importación) o que no se publica en ninguna tienda.
        if (!a.shopify) return <Typography variant="body2" sx={{ color: 'text.secondary' }}>—</Typography>;
        const s = PUSH_LABELS[a.shopify.status];
        return (
          <Tooltip title={a.shopify.message ?? s.help}>
            <Chip size="small" variant={a.shopify.status === 'done' ? 'outlined' : 'filled'} color={s.color} label={s.label} />
          </Tooltip>
        );
      },
    },
  ];

  return (
    <Stack spacing={2}>
      {failed && (
        <Alert
          severity="error"
          variant="outlined"
          action={
            canWrite ? (
              <Button color="inherit" size="small" startIcon={<ReplayIcon />} loading={retrying} onClick={() => void retry()}>
                Reintentar
              </Button>
            ) : undefined
          }
        >
          Algunos cambios no se pudieron enviar a Shopify tras varios intentos. Pasa el mouse sobre “Error” para ver el motivo.
        </Alert>
      )}
      <TableSearch placeholder="Buscar por producto, variante o SKU…" />
      <DataTable
        columns={columns}
        data={page}
        getRowId={(a) => a.id}
        searchQuery={searchQuery}
        emptyMessage="Aún no hay movimientos."
        aria-label="Movimientos de inventario"
      />
    </Stack>
  );
}
