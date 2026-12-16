'use client';

import type { ShopifyPushStatus } from '@erp/contracts';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

type Label = { label: string; color: 'success' | 'info' | 'error' | 'default'; help: (what: string) => string };

/** Estado del envío de un producto o colección a una tienda. `help('del producto')`. */
export const SHOPIFY_PUSH_LABELS: Record<ShopifyPushStatus, Label> = {
  done: { label: 'Al día', color: 'success', help: (what) => `Shopify tiene los últimos cambios ${what}` },
  pending: { label: 'Enviando…', color: 'info', help: () => 'Los cambios se envían a Shopify en unos segundos' },
  error: { label: 'Error', color: 'error', help: () => 'Shopify no aceptó los cambios' },
  skipped: { label: 'No se envió', color: 'default', help: () => 'No se envió' },
};

/** Cada cuánto se vuelve a consultar mientras hay un envío en curso (y hasta cuántas veces). */
const POLL_MS = 3000;
const MAX_POLLS = 20;

/** Mientras se envía, refresca la página para mostrar el resultado sin recargar a mano. */
export function useRefreshWhile(pending: boolean) {
  const router = useRouter();
  useEffect(() => {
    if (!pending) return;
    let polls = 0;
    const timer = setInterval(() => {
      if (++polls > MAX_POLLS) return clearInterval(timer);
      router.refresh();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, router]);
}
