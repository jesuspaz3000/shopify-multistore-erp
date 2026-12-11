'use client';

import type { ProductExportFormat, ProductExportInput, ProductStatus } from '@erp/contracts';
import CloseIcon from '@mui/icons-material/Close';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormLabel from '@mui/material/FormLabel';
import IconButton from '@mui/material/IconButton';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { exportProducts } from '../api/products.api';

/** Qué exportar (como en Shopify). */
type Scope = 'page' | 'all' | 'selected' | 'search';

type Props = {
  open: boolean;
  onClose: () => void;
  tenant: string;
  /** Handle de la tienda elegida arriba (null = todas): "todos" son los de esa tienda. */
  shop: string | null;
  /** Productos de la página visible y los seleccionados en ella. */
  pageIds: number[];
  selectedIds: number[];
  /** Búsqueda y estado aplicados, y cuántos productos coinciden (solo si hay filtro). */
  q?: string;
  status?: ProductStatus;
  matches: number | null;
};

const plural = (n: number) => `${n} producto${n === 1 ? '' : 's'}`;

/** Diálogo "Exportar productos": CSV con el formato de Shopify (se abre en Excel o se reimporta en Shopify). */
export default function ExportProductsDialog({ open, onClose, tenant, shop, pageIds, selectedIds, q, status, matches }: Props) {
  const notify = useUiStore((s) => s.notify);
  const [scope, setScope] = useState<Scope>('page');
  const [format, setFormat] = useState<ProductExportFormat>('spreadsheet');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Al abrir: con productos seleccionados se proponen esos; si no, la página actual.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setScope(selectedIds.length > 0 ? 'selected' : 'page');
      setError(null);
    }
  }

  const input = (): ProductExportInput => {
    const filters = { shop: shop ?? undefined, format };
    switch (scope) {
      case 'page':
        return { ids: pageIds, format };
      case 'selected':
        return { ids: selectedIds, format };
      case 'search':
        return { ...filters, q, status };
      case 'all':
        return filters;
    }
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await exportProducts(tenant, input());
      notify('Exportación lista: revisa tus descargas');
      onClose();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo exportar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm" aria-labelledby="export-products-title">
      <DialogTitle id="export-products-title" sx={{ pr: 6 }}>
        Exportar productos
      </DialogTitle>
      <IconButton aria-label="Cerrar" onClick={onClose} disabled={busy} sx={{ position: 'absolute', right: 12, top: 12 }}>
        <CloseIcon />
      </IconButton>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ mb: 2 }}>
          El archivo CSV tiene el formato de Shopify: puedes abrirlo en una hoja de cálculo o importarlo en Shopify para crear o actualizar
          productos. Incluye datos, variantes, precios e imágenes, pero no las cantidades de inventario.
        </Typography>

        <FormControl sx={{ mb: 2, display: 'block' }}>
          <FormLabel id="export-scope" sx={{ color: 'text.primary', fontWeight: 600, '&.Mui-focused': { color: 'text.primary' } }}>
            Exportar
          </FormLabel>
          <RadioGroup aria-labelledby="export-scope" value={scope} onChange={(e) => setScope(e.target.value as Scope)}>
            <FormControlLabel value="page" control={<Radio size="small" />} label="Página actual" disabled={pageIds.length === 0} />
            <FormControlLabel value="all" control={<Radio size="small" />} label={shop ? 'Todos los productos de la tienda' : 'Todos los productos'} />
            <FormControlLabel
              value="selected"
              control={<Radio size="small" />}
              label={`Seleccionados: ${plural(selectedIds.length)}`}
              disabled={selectedIds.length === 0}
            />
            <FormControlLabel
              value="search"
              control={<Radio size="small" />}
              label={matches === null ? 'Productos que coinciden con tu búsqueda' : `${plural(matches)} ${matches === 1 ? 'coincide' : 'coinciden'} con tu búsqueda`}
              disabled={matches === null || matches === 0}
            />
          </RadioGroup>
        </FormControl>

        <FormControl sx={{ display: 'block' }}>
          <FormLabel id="export-format" sx={{ color: 'text.primary', fontWeight: 600, '&.Mui-focused': { color: 'text.primary' } }}>
            Exportar como
          </FormLabel>
          <RadioGroup aria-labelledby="export-format" value={format} onChange={(e) => setFormat(e.target.value as ProductExportFormat)}>
            <FormControlLabel value="spreadsheet" control={<Radio size="small" />} label="CSV para Excel, Numbers u otros programas de hoja de cálculo" />
            <FormControlLabel value="plain" control={<Radio size="small" />} label="Archivo CSV sin formato" />
          </RadioGroup>
        </FormControl>

        {error && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {error}
          </Alert>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose} disabled={busy} color="inherit">
          Cancelar
        </Button>
        <Button onClick={() => void run()} variant="contained" startIcon={<FileDownloadOutlinedIcon />} loading={busy} loadingPosition="start">
          Exportar productos
        </Button>
      </DialogActions>
    </Dialog>
  );
}
