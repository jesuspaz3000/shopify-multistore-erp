'use client';

import type { OrderLookupProduct, OrderLookupVariant } from '@erp/contracts';
import CloseIcon from '@mui/icons-material/Close';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import SearchIcon from '@mui/icons-material/Search';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@/lib/http';
import { lookupOrderItems } from '../api/orders.api';
import { money } from '../order-labels';

type Picked = { product: OrderLookupProduct; variant: OrderLookupVariant };

type Props = {
  open: boolean;
  tenant: string;
  shopId: number;
  currency: string;
  /** Búsqueda con la que se abre (lo que se escribió en el campo "Buscar productos"). */
  initialQuery: string;
  onClose: () => void;
  onAdd: (picked: Picked[]) => void;
};

const MAX = 500;

/** "Seleccionar productos" de Shopify: productos con sus variantes, disponible y precio; se eligen varias a la vez. */
export default function ProductPickerDialog({ open, tenant, shopId, currency, initialQuery, onClose, onAdd }: Props) {
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [q, setQ] = useState(initialQuery);
  const [products, setProducts] = useState<OrderLookupProduct[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Map<string, Picked>>(new Map());
  const request = useRef(0);

  // Al abrir: búsqueda inicial y nada elegido.
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQ(initialQuery);
      setSelected(new Map());
    }
  }

  useEffect(() => {
    if (!open) return;
    const id = ++request.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await lookupOrderItems(tenant, shopId, 'products', q);
        if (id === request.current) setProducts(res.products);
      } catch (e) {
        if (id === request.current) setError(e instanceof ApiError ? e.message : 'No se pudieron buscar los productos');
      } finally {
        if (id === request.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [open, q, tenant, shopId]);

  const toggle = (picks: Picked[], on: boolean) =>
    setSelected((prev) => {
      const next = new Map(prev);
      for (const p of picks) {
        if (on && next.size < MAX) next.set(p.variant.id, p);
        if (!on) next.delete(p.variant.id);
      }
      return next;
    });

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" fullScreen={fullScreen} aria-labelledby="pick-products-title">
      <DialogTitle id="pick-products-title" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', pr: 1.5 }}>
        Seleccionar productos
        <IconButton aria-label="Cerrar" onClick={onClose}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <Box sx={{ px: 3, pb: 1.5 }}>
        <TextField
          autoFocus
          fullWidth
          size="small"
          placeholder="Buscar productos"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          slotProps={{
            htmlInput: { 'aria-label': 'Buscar productos', maxLength: 100 },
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
      <Box sx={{ height: 3 }}>{loading && <LinearProgress />}</Box>
      <DialogContent dividers sx={{ p: 0, minHeight: 320 }}>
        {error && (
          <Alert severity="error" sx={{ m: 2 }}>
            {error}
          </Alert>
        )}
        <Stack direction="row" sx={{ px: 2, py: 1, bgcolor: 'action.hover', borderBottom: 1, borderColor: 'divider' }}>
          <Typography variant="caption" sx={{ flex: 1, color: 'text.secondary', fontWeight: 600 }}>
            Producto
          </Typography>
          <Typography variant="caption" sx={{ width: 90, textAlign: 'right', color: 'text.secondary', fontWeight: 600 }}>
            Disponible
          </Typography>
          <Typography variant="caption" sx={{ width: 120, textAlign: 'right', color: 'text.secondary', fontWeight: 600 }}>
            Precio
          </Typography>
        </Stack>
        {products?.length === 0 && !loading && (
          <Typography variant="body2" sx={{ p: 3, textAlign: 'center', color: 'text.secondary' }}>
            No hay productos que coincidan con la búsqueda.
          </Typography>
        )}
        {products?.map((p) => {
          const picks = p.variants.map((variant) => ({ product: p, variant }));
          const chosen = picks.filter((x) => selected.has(x.variant.id)).length;
          const single = p.variants.length === 1 ? p.variants[0]! : null;
          return (
            <Box key={p.id} sx={{ borderBottom: 1, borderColor: 'divider' }}>
              <Row
                checked={picks.length > 0 && chosen === picks.length}
                indeterminate={chosen > 0 && chosen < picks.length}
                disabled={!picks.length}
                label={p.title}
                image={p.image}
                onToggle={(on) => toggle(picks, on)}
                available={single ? single.available : undefined}
                price={single ? money(single.price, currency) : undefined}
              />
              {!single &&
                picks.map((x) => (
                  <Row
                    key={x.variant.id}
                    nested
                    checked={selected.has(x.variant.id)}
                    label={x.variant.title}
                    onToggle={(on) => toggle([x], on)}
                    available={x.variant.available}
                    price={money(x.variant.price, currency)}
                  />
                ))}
            </Box>
          );
        })}
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'space-between', px: 2 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary', px: 1, py: 0.5, borderRadius: 2, bgcolor: 'action.hover' }}>
          {selected.size}/{MAX} variantes seleccionadas
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose}>Cancelar</Button>
          <Button variant="contained" disabled={!selected.size} onClick={() => onAdd([...selected.values()])}>
            Agregar
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}

function Row(props: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  nested?: boolean;
  label: string;
  image?: string | null;
  available?: number | null;
  price?: string;
  onToggle: (on: boolean) => void;
}) {
  return (
    <Stack
      direction="row"
      spacing={1.5}
      sx={{ alignItems: 'center', px: 1, py: props.nested ? 0.25 : 0.75, pl: props.nested ? 5 : 1, cursor: props.disabled ? 'default' : 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
      onClick={() => !props.disabled && props.onToggle(!props.checked)}
    >
      <Checkbox
        checked={props.checked}
        indeterminate={props.indeterminate}
        disabled={props.disabled}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => props.onToggle(e.target.checked)}
        slotProps={{ input: { 'aria-label': props.label } }}
      />
      {!props.nested && (
        <Box sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: 1, border: 1, borderColor: 'divider', overflow: 'hidden', display: 'grid', placeItems: 'center' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- miniatura del CDN de Shopify */}
          {props.image ? <img src={props.image} alt="" width={40} height={40} style={{ objectFit: 'cover' }} /> : <ImageOutlinedIcon fontSize="small" sx={{ color: 'text.disabled' }} />}
        </Box>
      )}
      <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>
        {props.label}
      </Typography>
      <Stack direction="row" spacing={0.5} sx={{ width: 90, justifyContent: 'flex-end', alignItems: 'center' }}>
        {props.available !== undefined && props.available !== null && props.available <= 0 && <WarningAmberIcon fontSize="small" color="warning" aria-label="Sin inventario" />}
        <Typography variant="body2">{props.available === undefined ? '' : props.available === null ? '—' : props.available}</Typography>
      </Stack>
      <Typography variant="body2" sx={{ width: 120, textAlign: 'right', pr: 1 }}>
        {props.price ?? ''}
      </Typography>
    </Stack>
  );
}
