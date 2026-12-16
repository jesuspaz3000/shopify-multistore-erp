'use client';

import type { ProductListItem } from '@erp/contracts';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import SearchIcon from '@mui/icons-material/Search';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { mediaSrc } from '@/features/products/api/media.api';
import { priceRange } from '@/features/products/product-labels';
import { ApiError } from '@/lib/http';
import { searchProducts } from '../api/collections.api';

type Props = {
  tenant: string;
  /** Tienda elegida arriba (solo sus productos); null = todo el catálogo. */
  shop: string | null;
  open: boolean;
  /** Productos ya elegidos, en orden. */
  value: number[];
  onClose: () => void;
  onConfirm: (productIds: number[]) => void;
};

const PAGE_SIZE = 20;

/** Elegir a mano los productos de la colección. Los nuevos van al final; desmarcar uno lo quita. */
export default function ProductPickerDialog({ open, onClose, ...props }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      {/* Se monta al abrir: cada vez empieza con lo elegido hasta ese momento. */}
      <Picker onClose={onClose} {...props} />
    </Dialog>
  );
}

function Picker({ tenant, shop, value, onClose, onConfirm }: Omit<Props, 'open'>) {
  const [chosen, setChosen] = useState(value);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<ProductListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () => {
        setLoading(true);
        searchProducts(tenant, { q: q.trim() || undefined, shop: shop ?? undefined, page, pageSize: PAGE_SIZE })
          .then((result) => {
            if (cancelled) return;
            setItems((prev) => (page === 1 ? result.items : [...prev, ...result.items]));
            setTotal(result.total);
            setError(null);
          })
          .catch((e) => !cancelled && setError(e instanceof ApiError ? e.message : 'No se pudieron cargar los productos'))
          .finally(() => !cancelled && setLoading(false));
      },
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tenant, shop, q, page]);

  const toggle = (id: number) => setChosen((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  return (
    <>
      <DialogTitle>Agregar productos</DialogTitle>
      <DialogContent sx={{ p: 0 }}>
        <Box sx={{ px: 3, pb: 1.5, pt: 0.5 }}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            placeholder="Buscar por título, proveedor o SKU…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            slotProps={{
              htmlInput: { 'aria-label': 'Buscar productos' },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>
        <Box sx={{ height: 2 }}>{loading && <LinearProgress aria-label="Cargando productos" />}</Box>
        {error && (
          <Alert severity="error" sx={{ m: 2 }}>
            {error}
          </Alert>
        )}
        <List disablePadding sx={{ height: 400, overflowY: 'auto', borderTop: 1, borderColor: 'divider' }} aria-label="Productos">
          {items.map((p) => {
            const checked = chosen.includes(p.id);
            return (
              <ListItemButton key={p.id} onClick={() => toggle(p.id)} role="checkbox" aria-checked={checked} aria-label={p.title} divider sx={{ gap: 1.5, px: 2 }}>
                <Checkbox checked={checked} tabIndex={-1} disableRipple size="small" sx={{ p: 0.5 }} slotProps={{ input: { 'aria-hidden': true } }} />
                <Avatar
                  variant="rounded"
                  src={p.imageUrl ? mediaSrc(p.imageUrl) : undefined}
                  alt=""
                  sx={{ width: 40, height: 40, bgcolor: 'action.hover', color: 'text.disabled', border: 1, borderColor: 'divider', '& img': { objectFit: 'contain' } }}
                >
                  <ImageOutlinedIcon fontSize="small" />
                </Avatar>
                <ListItemText primary={p.title} slotProps={{ primary: { noWrap: true, variant: 'body2' } }} />
                <Typography variant="body2" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
                  {priceRange(p.minPrice, p.maxPrice, p.currency)}
                </Typography>
              </ListItemButton>
            );
          })}
          {!loading && !error && items.length === 0 && (
            <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', p: 4 }}>
              {q ? `Sin resultados para "${q}".` : 'No hay productos.'}
            </Typography>
          )}
          {items.length > 0 && items.length < total && (
            <Box sx={{ textAlign: 'center', p: 1.5 }}>
              <Button size="small" disabled={loading} onClick={() => setPage(page + 1)}>
                Mostrar más ({items.length} de {total})
              </Button>
            </Box>
          )}
        </List>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between', px: 3, py: 2 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          {chosen.length} elegido{chosen.length === 1 ? '' : 's'}
        </Typography>
        <Box>
          <Button onClick={onClose} color="inherit">
            Cancelar
          </Button>
          <Button variant="contained" onClick={() => onConfirm(chosen)} sx={{ ml: 1 }}>
            Listo
          </Button>
        </Box>
      </DialogActions>
    </>
  );
}
