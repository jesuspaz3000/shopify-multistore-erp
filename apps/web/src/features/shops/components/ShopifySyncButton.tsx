'use client';

import type { ShopOptionResponse } from '@erp/contracts';
import SyncIcon from '@mui/icons-material/Sync';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Tooltip from '@mui/material/Tooltip';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { syncShopify } from '../api/shops.api';

type Props = {
  tenant: string;
  /** Tiendas conectadas a revisar: la elegida arriba o todas. Sin tiendas no se muestra. */
  shops: Pick<ShopOptionResponse, 'id' | 'name'>[];
};

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * "Sincronizar": trae ya de Shopify lo que cambió (productos, colecciones y stock), sin esperar la
 * revisión automática. Con "Todas las tiendas" revisa cada tienda conectada, una tras otra.
 */
export default function ShopifySyncButton({ tenant, shops }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [busy, setBusy] = useState(false);
  if (shops.length === 0) return null;

  const run = async () => {
    setBusy(true);
    const totals = { products: 0, collections: 0, stock: 0, customers: 0, failed: 0 };
    const errors: string[] = [];
    for (const shop of shops) {
      try {
        const { result, error } = await syncShopify(tenant, shop.id);
        if (error || !result) errors.push(`${shop.name}: ${error ?? 'no se pudo sincronizar'}`);
        else for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] += result[k] ?? 0;
      } catch (e) {
        errors.push(`${shop.name}: ${e instanceof ApiError ? e.message : 'no se pudo sincronizar'}`);
      }
    }
    setBusy(false);
    router.refresh();

    if (errors.length > 0) return notify(errors.join(' · '), 'error');
    const changes = [
      totals.products && plural(totals.products, 'producto', 'productos'),
      totals.collections && plural(totals.collections, 'colección', 'colecciones'),
      totals.stock && `${plural(totals.stock, 'cambio', 'cambios')} de stock`,
      totals.customers && plural(totals.customers, 'cliente', 'clientes'),
    ].filter(Boolean);
    const failed = totals.failed ? ` (${plural(totals.failed, 'producto falló', 'productos fallaron')})` : '';
    notify(changes.length ? `Sincronizado: ${changes.join(', ')}${failed}` : `Todo al día con Shopify${failed}`, totals.failed ? 'info' : 'success');
  };

  return (
    <Tooltip title={`Traer ahora los cambios de ${shops.length === 1 ? shops[0].name : 'tus tiendas'} en Shopify (productos, colecciones, stock y clientes)`}>
      <span>
        <Button
          variant="outlined"
          color="inherit"
          disabled={busy}
          onClick={() => void run()}
          startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <SyncIcon />}
        >
          {busy ? 'Sincronizando…' : 'Sincronizar'}
        </Button>
      </span>
    </Tooltip>
  );
}
