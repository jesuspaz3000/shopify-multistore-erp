'use client';

import type { DiscountLookupItem, DiscountLookupKind, DiscountProduct } from '@erp/contracts';
import CloseIcon from '@mui/icons-material/Close';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import SearchIcon from '@mui/icons-material/Search';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormHelperText from '@mui/material/FormHelperText';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { ApiError } from '@/lib/http';
import { lookupDiscountTargets } from '../api/discounts.api';

/** Lo elegido: producto (con variantes), colección, cliente o segmento de la tienda. */
export type Target = { id: string; title?: string; image?: string | null; subtitle?: string | null; productsCount?: number } & Partial<
  Pick<DiscountProduct, 'totalVariants' | 'variantIds'>
>;

const NOUN: Record<DiscountLookupKind, { plural: string; search: string; title: string }> = {
  products: { plural: 'productos', search: 'Buscar productos', title: 'Agregar productos' },
  collections: { plural: 'colecciones', search: 'Buscar colecciones', title: 'Agregar colecciones' },
  customers: { plural: 'clientes', search: 'Buscar clientes', title: 'Agregar clientes' },
  segments: { plural: 'segmentos', search: 'Buscar segmentos', title: 'Agregar segmentos' },
};

function fromLookup(kind: DiscountLookupKind, i: DiscountLookupItem): Target {
  if (kind === 'products') return { id: i.id, title: i.title, image: i.image, totalVariants: i.totalVariants ?? 1, variantIds: null };
  if (kind === 'collections') return { id: i.id, title: i.title, image: i.image, productsCount: i.productsCount ?? 0 };
  return { id: i.id, title: i.title, subtitle: i.subtitle };
}

function detail(kind: DiscountLookupKind, t: Target): string | null {
  if (kind === 'products' && t.variantIds) return `(${t.variantIds.length} de ${t.totalVariants ?? t.variantIds.length} variantes seleccionadas)`;
  if (kind === 'collections' && t.productsCount != null) return `${t.productsCount} ${t.productsCount === 1 ? 'producto' : 'productos'}`;
  return t.subtitle ?? null;
}

type Props<T extends Target> = {
  tenant: string;
  shopId: number | null;
  kind: DiscountLookupKind;
  value: T[];
  onChange: (value: T[]) => void;
  disabled?: boolean;
  error?: string;
};

/** Buscador con "Explorar" y la lista de lo elegido (como en el formulario de descuentos de Shopify). */
export default function TargetPicker<T extends Target>({ tenant, shopId, kind, value, onChange, disabled, error }: Props<T>) {
  const [dialog, setDialog] = useState<{ q: string } | null>(null);
  const noun = NOUN[kind];
  const off = disabled || !shopId;

  return (
    <Stack spacing={1.5}>
      <Stack direction="row" spacing={1}>
        <TextField
          size="small"
          fullWidth
          placeholder={noun.search}
          aria-label={noun.search}
          disabled={off}
          value=""
          // Al escribir se abre el buscador con lo escrito.
          onChange={(e) => setDialog({ q: e.target.value })}
          error={!!error}
          slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
        />
        <Button variant="outlined" disabled={off} onClick={() => setDialog({ q: '' })}>
          Explorar
        </Button>
      </Stack>
      {error && <FormHelperText error>{error}</FormHelperText>}
      {!shopId && <FormHelperText>Elige primero la tienda.</FormHelperText>}
      {value.length > 0 && (
        <List disablePadding sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>
          {value.map((t, i) => (
            <ListItem
              key={t.id}
              divider={i < value.length - 1}
              secondaryAction={
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                  {kind === 'products' && (t.totalVariants ?? 1) > 1 && (
                    <Button size="small" disabled={disabled} onClick={() => setDialog({ q: t.title ?? '' })}>
                      Editar
                    </Button>
                  )}
                  <IconButton aria-label={`Quitar ${t.title ?? ''}`} disabled={disabled} onClick={() => onChange(value.filter((x) => x.id !== t.id))}>
                    <CloseIcon fontSize="small" />
                  </IconButton>
                </Stack>
              }
              sx={{ pr: 14 }}
            >
              {(kind === 'products' || kind === 'collections') && <Thumb src={t.image} />}
              <ListItemText primary={t.title ?? t.id} secondary={detail(kind, t)} sx={{ ml: kind === 'products' || kind === 'collections' ? 1.5 : 0 }} />
            </ListItem>
          ))}
        </List>
      )}
      {dialog && shopId && (
        <PickerDialog
          tenant={tenant}
          shopId={shopId}
          kind={kind}
          initialQuery={dialog.q}
          initial={value}
          onClose={() => setDialog(null)}
          onDone={(next) => {
            onChange(next as T[]);
            setDialog(null);
          }}
        />
      )}
    </Stack>
  );
}

function Thumb({ src }: { src?: string | null }) {
  return (
    <Avatar variant="rounded" src={src ?? undefined} alt="" sx={{ width: 40, height: 40, bgcolor: 'action.hover', color: 'text.secondary' }}>
      <ImageOutlinedIcon fontSize="small" />
    </Avatar>
  );
}

type DialogProps = {
  tenant: string;
  shopId: number;
  kind: DiscountLookupKind;
  initialQuery: string;
  initial: Target[];
  onClose: () => void;
  onDone: (value: Target[]) => void;
};

function PickerDialog({ tenant, shopId, kind, initialQuery, initial, onClose, onDone }: DialogProps) {
  const [q, setQ] = useState(initialQuery);
  const [results, setResults] = useState<DiscountLookupItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Target[]>(initial);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      lookupDiscountTargets(tenant, shopId, kind, q)
        .then((r) => {
          if (!cancelled) {
            setResults(r);
            setError(null);
          }
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(e instanceof ApiError ? e.message : 'No se pudo buscar en Shopify');
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tenant, shopId, kind, q]);

  const find = (id: string) => chosen.find((c) => c.id === id);
  const toggle = (item: DiscountLookupItem) =>
    setChosen((list) => (list.some((c) => c.id === item.id) ? list.filter((c) => c.id !== item.id) : [...list, fromLookup(kind, item)]));

  /** Marcar o desmarcar una variante (todas marcadas = el producto completo). */
  const toggleVariant = (item: DiscountLookupItem, variantId: string) =>
    setChosen((list) => {
      const all = (item.variants ?? []).map((v) => v.id);
      const current = list.find((c) => c.id === item.id);
      const selected = current ? (current.variantIds ?? all) : [];
      const next = selected.includes(variantId) ? selected.filter((v) => v !== variantId) : [...selected, variantId];
      const rest = list.filter((c) => c.id !== item.id);
      if (!next.length) return rest;
      const product = { ...(current ?? fromLookup(kind, item)), variantIds: next.length === all.length ? null : next };
      return current ? list.map((c) => (c.id === item.id ? product : c)) : [...rest, product];
    });

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="picker-title">
      <DialogTitle id="picker-title">{NOUN[kind].title}</DialogTitle>
      <DialogContent dividers sx={{ p: 0 }}>
        <Box sx={{ p: 2, pb: 1 }}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            placeholder={NOUN[kind].search}
            aria-label={NOUN[kind].search}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
        </Box>
        {error && (
          <Alert severity="error" sx={{ mx: 2, mb: 1 }}>
            {error}
          </Alert>
        )}
        {!results && !error && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress size={28} aria-label="Buscando" />
          </Box>
        )}
        {results?.length === 0 && (
          <Typography sx={{ color: 'text.secondary', textAlign: 'center', py: 4 }}>No se encontraron {NOUN[kind].plural}.</Typography>
        )}
        {results && results.length > 0 && (
          <List dense sx={{ maxHeight: 420, overflow: 'auto' }}>
            {results.map((item) => {
              const current = find(item.id);
              const variants = item.variants ?? [];
              const partial = !!current?.variantIds && current.variantIds.length < variants.length;
              return (
                <Box key={item.id}>
                  <ListItemButton onClick={() => toggle(item)} sx={{ gap: 1 }}>
                    <Checkbox edge="start" checked={!!current} indeterminate={partial} tabIndex={-1} slotProps={{ input: { 'aria-label': item.title } }} />
                    {(kind === 'products' || kind === 'collections') && <Thumb src={item.image} />}
                    <ListItemText primary={item.title} secondary={item.subtitle ?? (kind === 'collections' ? `${item.productsCount ?? 0} productos` : null)} />
                  </ListItemButton>
                  {variants.map((v) => (
                    <ListItemButton key={v.id} onClick={() => toggleVariant(item, v.id)} sx={{ pl: 9 }}>
                      <Checkbox
                        edge="start"
                        size="small"
                        checked={!!current && (!current.variantIds || current.variantIds.includes(v.id))}
                        tabIndex={-1}
                        slotProps={{ input: { 'aria-label': `${item.title} - ${v.title}` } }}
                      />
                      <ListItemText primary={v.title} />
                    </ListItemButton>
                  ))}
                </Box>
              );
            })}
          </List>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary', mr: 'auto' }}>
          {chosen.length} {chosen.length === 1 ? 'seleccionado' : 'seleccionados'}
        </Typography>
        <Button variant="outlined" onClick={onClose}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={() => onDone(chosen)}>
          Listo
        </Button>
      </DialogActions>
    </Dialog>
  );
}
