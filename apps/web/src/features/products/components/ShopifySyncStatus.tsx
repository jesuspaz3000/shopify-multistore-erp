'use client';

import type { ProductShopifySync, ShopifyPushStatus } from '@erp/contracts';
import CloudDownloadIcon from '@mui/icons-material/CloudDownloadOutlined';
import ReplayIcon from '@mui/icons-material/Replay';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { pullProductFromShopify, retryProductPush } from '../api/products.api';

const LABELS: Record<ShopifyPushStatus, { label: string; color: 'success' | 'info' | 'error' | 'default'; help: string }> = {
  done: { label: 'Al día', color: 'success', help: 'Shopify tiene los últimos cambios del producto' },
  pending: { label: 'Enviando…', color: 'info', help: 'Los cambios se envían a Shopify en unos segundos' },
  error: { label: 'Error', color: 'error', help: 'Shopify no aceptó los cambios' },
  skipped: { label: 'No se envió', color: 'default', help: 'No se envió' },
};

/** Cada cuánto se vuelve a consultar mientras hay un envío en curso (y hasta cuántas veces). */
const POLL_MS = 3000;
const MAX_POLLS = 20;

type Props = { tenant: string; productId: number; shops: ProductShopifySync[]; canWrite: boolean };

/** Estado del envío del producto a cada tienda Shopify donde está (ficha del producto). */
export default function ShopifySyncStatus({ tenant, productId, shops, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [retrying, setRetrying] = useState(false);
  const [pullFrom, setPullFrom] = useState<ProductShopifySync | null>(null);
  const [pulling, setPulling] = useState(false);
  const [pullError, setPullError] = useState<string | null>(null);
  const pending = shops.some((s) => s.status === 'pending');
  const failed = shops.filter((s) => s.status === 'error');

  // Mientras se envía, se refresca la ficha para mostrar el resultado sin recargar a mano.
  useEffect(() => {
    if (!pending) return;
    let polls = 0;
    const timer = setInterval(() => {
      if (++polls > MAX_POLLS) return clearInterval(timer);
      router.refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, router]);

  if (shops.length === 0) return null;

  const retry = async () => {
    setRetrying(true);
    try {
      await retryProductPush(tenant, productId);
      notify('El producto se volverá a enviar a Shopify');
      router.refresh();
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'No se pudo reintentar', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const pull = async (shop: ProductShopifySync) => {
    setPulling(true);
    setPullError(null);
    try {
      const { warnings } = await pullProductFromShopify(tenant, shop.shopId, productId);
      setPullFrom(null);
      notify(warnings.length ? `Producto traído de ${shop.shopName}. ${warnings.map((w) => w.message).join(' · ')}` : `Producto actualizado con los datos de ${shop.shopName}`);
      router.refresh(); // nueva versión: el formulario se vuelve a cargar con los datos traídos
    } catch (error) {
      setPullError(error instanceof ApiError ? error.message : 'No se pudo traer el producto');
    } finally {
      setPulling(false);
    }
  };

  return (
    <Stack spacing={1.5} sx={{ mb: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Shopify:
        </Typography>
        {shops.map((s) => {
          const l = LABELS[s.status];
          return (
            <Stack key={s.shopId} direction="row" sx={{ alignItems: 'center' }}>
              <Tooltip title={s.message ?? l.help}>
                <Chip size="small" variant={s.status === 'done' ? 'outlined' : 'filled'} color={l.color} label={`${s.shopName} · ${l.label}`} />
              </Tooltip>
              {canWrite && (
                <Tooltip title="Reemplaza los datos del producto por los que tiene en Shopify, sin esperar la sincronización automática">
                  <Button
                    size="small"
                    startIcon={<CloudDownloadIcon fontSize="small" />}
                    aria-label={`Traer de ${s.shopName}`}
                    onClick={() => setPullFrom(s)}
                    sx={{ ml: 0.5, textTransform: 'none' }}
                  >
                    {/* Con varias tiendas, el nombre dice de cuál se trae. */}
                    {shops.length > 1 ? `Actualizar desde ${s.shopName}` : 'Actualizar desde Shopify'}
                  </Button>
                </Tooltip>
              )}
            </Stack>
          );
        })}
      </Stack>
      {failed.length > 0 && (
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
          Los cambios no se pudieron enviar a {failed.map((s) => s.shopName).join(', ')}: {failed[0].message ?? 'error desconocido'}
        </Alert>
      )}
      <ConfirmDialog
        item={pullFrom}
        title={(s) => `¿Actualizar el producto desde ${s.shopName}?`}
        description={(s) => (
          <>
            Los datos, variantes, imágenes y colecciones del producto se reemplazarán por los que tiene en <strong>{s.shopName}</strong>, y su
            stock en las bodegas en espejo. {s.status !== 'done' && 'Los cambios del ERP que aún no se enviaron a Shopify se perderán. '}
            Si tienes cambios sin guardar en esta página, también se descartan.
          </>
        )}
        confirmLabel="Actualizar"
        confirmColor="primary"
        busy={pulling}
        error={pullError}
        onConfirm={(s) => void pull(s)}
        onCancel={() => {
          setPullFrom(null);
          setPullError(null);
        }}
      />
    </Stack>
  );
}
