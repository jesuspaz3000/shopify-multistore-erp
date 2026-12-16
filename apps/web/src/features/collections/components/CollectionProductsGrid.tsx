'use client';

import type { CollectionPreviewInput, CollectionSortOrder } from '@erp/contracts';
import { COLLECTION_SORT_ORDERS } from '@erp/contracts';
import CloseIcon from '@mui/icons-material/Close';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import LinearProgress from '@mui/material/LinearProgress';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import TextLink from '@/components/ui/TextLink';
import { mediaSrc } from '@/features/products/api/media.api';
import { PRODUCT_STATUS_LABELS, priceRange } from '@/features/products/product-labels';
import { SORT_LABELS } from '../collection-labels';
import { useCollectionProducts } from './useCollectionProducts';

type Props = {
  tenant: string;
  productsPath: string;
  membership: CollectionPreviewInput;
  /** La decide Shopify: se muestran los productos guardados de esta colección. */
  savedId?: number;
  sortOrder: CollectionSortOrder;
  onSort: (order: CollectionSortOrder) => void;
  onRemove: (productId: number) => void;
  disabled?: boolean;
};

const GRID = { display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(4, 1fr)' }, gap: 1.5 } as const;
const TILE = { aspectRatio: '1', border: 1, borderColor: 'divider', borderRadius: 2, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'text.disabled' } as const;

/** "Artículos de la colección": tarjetas de los productos que tiene (o tendrá al guardar). */
export default function CollectionProductsGrid({ tenant, productsPath, membership, savedId, sortOrder, onSort, onRemove, disabled }: Props) {
  const { items, total, loading, first, error, loadMore, loadingMore } = useCollectionProducts(tenant, membership, savedId);
  return (
    <Box>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1, flexWrap: 'wrap' }}>
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }} aria-live="polite">
          Artículos de la colección{' '}
          {!first && (
            <Box component="span" sx={{ color: 'text.secondary' }}>
              {total}
            </Box>
          )}
        </Typography>
        <TextField select size="small" label="Ordenar" value={sortOrder} onChange={(e) => onSort(e.target.value as CollectionSortOrder)} disabled={disabled} sx={{ minWidth: 220 }}>
          {COLLECTION_SORT_ORDERS.map((s) => (
            <MenuItem key={s} value={s}>
              {SORT_LABELS[s]}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
      <Box sx={{ height: 2, mb: 1 }}>{loading && !first && <LinearProgress aria-label="Actualizando productos" />}</Box>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {first && !error ? (
        <Box sx={GRID}>
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} variant="rounded" sx={{ aspectRatio: '1', height: 'auto', borderRadius: 2 }} />
          ))}
        </Box>
      ) : items.length === 0 ? (
        <>
          {/* Huecos vacíos, como en Shopify. */}
          <Box sx={GRID} aria-hidden>
            {Array.from({ length: 4 }, (_, i) => (
              <Box key={i} sx={{ ...TILE, borderStyle: 'dashed' }}>
                <ImageOutlinedIcon />
              </Box>
            ))}
          </Box>
          <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', mt: 2 }}>
            {savedId ? 'Aún no tiene productos.' : 'Aún no tiene productos. Agrega condiciones o elígelos a mano en “Productos”.'}
          </Typography>
        </>
      ) : (
        <Box component="ul" sx={{ ...GRID, listStyle: 'none', p: 0, m: 0, opacity: loading ? 0.6 : 1, transition: 'opacity 150ms' }}>
          {items.map((p) => {
            const status = PRODUCT_STATUS_LABELS[p.status];
            return (
              <Box component="li" key={p.id} sx={{ position: 'relative', minWidth: 0 }}>
                <Box sx={{ ...TILE, bgcolor: 'action.hover' }}>
                  {p.imageUrl ? (
                    <Box component="img" src={mediaSrc(p.imageUrl)} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                  ) : (
                    <ImageOutlinedIcon />
                  )}
                </Box>
                {/* Solo se quitan los elegidos a mano; los demás entran por las condiciones. */}
                {p.selected && !disabled && !savedId && (
                  <IconButton
                    size="small"
                    onClick={() => onRemove(p.id)}
                    aria-label={`Quitar ${p.title}`}
                    sx={{ position: 'absolute', top: 6, right: 6, p: 0.25, bgcolor: 'background.paper', border: 1, borderColor: 'divider', '&:hover': { bgcolor: 'background.paper', borderColor: 'text.secondary' } }}
                  >
                    <CloseIcon fontSize="small" />
                  </IconButton>
                )}
                <TextLink href={`${productsPath}/${p.id}`} variant="body2" noWrap sx={{ display: 'block', fontWeight: 500, mt: 0.75 }}>
                  {p.title}
                </TextLink>
                <Typography variant="caption" noWrap component="div" sx={{ color: 'text.secondary' }}>
                  {priceRange(p.minPrice, p.maxPrice, p.currency)}
                </Typography>
                {p.status !== 'ACTIVE' && <Chip size="small" variant="outlined" label={status.label} color={status.color} sx={{ mt: 0.5 }} />}
              </Box>
            );
          })}
        </Box>
      )}
      {items.length > 0 && items.length < total && (
        <Box sx={{ textAlign: 'center', mt: 2 }}>
          <Button onClick={() => void loadMore()} loading={loadingMore} disabled={loading}>
            Mostrar más ({items.length} de {total})
          </Button>
        </Box>
      )}
      {items.length > 0 && (sortOrder === 'BEST_SELLING' || sortOrder === 'MOST_RELEVANT') && (
        <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 2 }}>
          “{SORT_LABELS[sortOrder]}” lo calcula Shopify: en la tienda el orden puede ser distinto al de aquí.
        </Typography>
      )}
    </Box>
  );
}
