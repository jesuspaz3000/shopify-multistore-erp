'use client';

import type { CollectionPreviewInput, CollectionProduct } from '@erp/contracts';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/lib/http';
import { listCollectionProducts, previewCollection } from '../api/collections.api';

const PAGE_SIZE = 24;
type Result = { key: string; items: CollectionProduct[]; total: number; page: number };

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'No se pudieron cargar los productos');

/**
 * Productos que tendría la colección con lo que hay en el formulario (se recalcula al cambiarlo, sin guardar).
 * `savedId`: la decide Shopify, así que se muestran los guardados.
 */
export function useCollectionProducts(tenant: string, membership: CollectionPreviewInput, savedId?: number) {
  // Identifica el contenido: solo se consulta cuando cambia algo que afecta a los productos.
  const key = JSON.stringify(membership);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    (page: number) =>
      savedId
        ? listCollectionProducts(tenant, savedId, { page, pageSize: PAGE_SIZE })
        : previewCollection(tenant, { ...(JSON.parse(key) as CollectionPreviewInput), page, pageSize: PAGE_SIZE }),
    [tenant, savedId, key],
  );

  useEffect(() => {
    let cancelled = false;
    // Al escribir se espera un poco antes de consultar (no una consulta por tecla).
    const timer = setTimeout(() => {
      load(1)
        .then(({ items, total }) => {
          if (cancelled) return;
          setResult({ key, items, total, page: 1 });
          setError(null);
        })
        .catch((e) => !cancelled && setError(messageOf(e)));
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [load, key]);

  const loadMore = async () => {
    if (!result) return;
    setLoadingMore(true);
    try {
      const next = await load(result.page + 1);
      setResult((prev) => (prev?.key === key ? { ...prev, items: [...prev.items, ...next.items], page: next.page } : prev));
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setLoadingMore(false);
    }
  };

  return { items: result?.items ?? [], total: result?.total ?? 0, loading: result?.key !== key && !error, first: !result, error, loadMore, loadingMore };
}
