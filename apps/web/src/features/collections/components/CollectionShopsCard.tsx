'use client';

import type { CollectionShopSync, ShopOptionResponse } from '@erp/contracts';
import ReplayIcon from '@mui/icons-material/Replay';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { SHOPIFY_PUSH_LABELS, useRefreshWhile } from '@/features/shops/shopify-push';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { retryCollectionPush } from '../api/collections.api';

type Props = {
  tenant: string;
  collectionId?: number;
  /** Tiendas donde ya está, con el estado de su envío. */
  synced: CollectionShopSync[];
  shops: ShopOptionResponse[];
  /** Tiendas donde se creará al guardar. */
  value: number[];
  onChange: (shopIds: number[]) => void;
  canWrite: boolean;
};

/** Tiendas Shopify de la colección: donde ya está (con su estado) y dónde más crearla. */
export default function CollectionShopsCard({ tenant, collectionId, synced, shops, value, onChange, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [retrying, setRetrying] = useState(false);
  useRefreshWhile(synced.some((s) => s.status === 'pending'));
  const available = shops.filter((s) => s.connected && !synced.some((x) => x.shopId === s.id));
  const failed = synced.filter((s) => s.status === 'error');
  // Se creó, pero con un aviso (ej. no se pudo publicar en los canales de venta).
  const warned = synced.filter((s) => s.status === 'done' && s.message);

  const retry = async () => {
    if (!collectionId) return;
    setRetrying(true);
    try {
      await retryCollectionPush(tenant, collectionId);
      notify('La colección se volverá a enviar a Shopify');
      router.refresh();
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'No se pudo reintentar', 'error');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <Stack spacing={1}>
      {synced.map((s) => {
        const l = SHOPIFY_PUSH_LABELS[s.status];
        return (
          <Stack key={s.shopId} direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
            <Typography variant="body2" noWrap>
              {s.shopName}
            </Typography>
            <Tooltip title={s.message ?? l.help('de la colección')}>
              <Chip size="small" variant={s.status === 'done' ? 'outlined' : 'filled'} color={l.color} label={l.label} />
            </Tooltip>
          </Stack>
        );
      })}
      {available.map((s) => (
        <FormControlLabel
          key={s.id}
          control={
            <Checkbox
              size="small"
              checked={value.includes(s.id)}
              onChange={(e) => onChange(e.target.checked ? [...value, s.id] : value.filter((id) => id !== s.id))}
              disabled={!canWrite}
            />
          }
          label={<Typography variant="body2">{s.name}</Typography>}
        />
      ))}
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
          {failed[0].shopName}: {failed[0].message ?? 'error desconocido'}
        </Alert>
      )}
      {warned.map((s) => (
        <Alert key={s.shopId} severity="warning" variant="outlined">
          {s.message}
        </Alert>
      ))}
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {synced.length === 0 && available.length === 0
          ? 'Conecta una tienda en Configuración → Tiendas para enviar la colección a Shopify.'
          : available.length > 0
            ? 'Al guardar se crea en las tiendas marcadas, en todos sus canales de venta.'
            : 'Los cambios se envían a Shopify al guardar.'}
      </Typography>
    </Stack>
  );
}
