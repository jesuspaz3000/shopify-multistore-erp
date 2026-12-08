'use client';

import { type AdjustmentReason, type InventoryRow, type LocationOptionResponse, MANUAL_ADJUSTMENT_REASONS, type Paginated } from '@erp/contracts';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import Alert from '@mui/material/Alert';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import TextLink from '@/components/ui/TextLink';
import { ApiError } from '@/lib/http';
import { mediaSrc } from '@/features/products/api/media.api';
import { adjustInventory } from '../api/inventory.api';
import { parseAvailableInput, REASON_LABELS } from '../inventory-labels';
import { useUiStore } from '@/stores/UiStoreProvider';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}: para enlazar al producto. */
  shopPath: string;
  page: Paginated<InventoryRow>;
  searchQuery?: string;
  /** Bodega elegida; null = todas (solo lectura). */
  locationId: number | null;
  /** Bodegas activas (para nombrar dónde está el stock en la vista de todas). */
  locations: LocationOptionResponse[];
  canWrite: boolean;
};

/** Cambio pendiente en una fila: lo escrito y el disponible que se veía al escribir (compare-and-set). */
type Edit = { text: string; original: number; row: InventoryRow };

/** Stock por variante. Con una bodega elegida, "Disponible" se edita en la tabla y se guarda en lote. */
export default function StockTable({ tenant, shopPath, page, searchQuery, locationId, locations, canWrite }: Props) {
  const router = useRouter();
  const [edits, setEdits] = useState<Record<number, Edit>>({});
  const [reason, setReason] = useState<Exclude<AdjustmentReason, 'initial'>>('correction');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Aviso global (AppShell): sobrevive al router.refresh() que vuelve a montar la página.
  const setToast = useUiStore((s) => s.notify);
  // Cantidades que devolvió el último guardado: se muestran al instante, hasta que llega la página refrescada.
  const [saved, setSaved] = useState<{ forPage: Paginated<InventoryRow>; levels: Record<number, { available: number; onHand: number }> }>({
    forPage: page,
    levels: {},
  });
  if (saved.forPage !== page) setSaved({ forPage: page, levels: {} });
  const editable = canWrite && locationId !== null;
  const shown = (r: InventoryRow) => ({ ...r, ...saved.levels[r.inventoryItemId] });

  const pending = Object.entries(edits).filter(([, e]) => e.text.trim() !== '' && e.text.trim() !== String(e.original));
  const invalid = pending.filter(([, e]) => !parseAvailableInput(e.text));

  const setEdit = (row: InventoryRow, text: string) => {
    setError(null);
    setEdits((prev) => ({ ...prev, [row.inventoryItemId]: { text, original: prev[row.inventoryItemId]?.original ?? row.available, row } }));
  };

  const save = async () => {
    if (!locationId || invalid.length) return;
    setSaving(true);
    setError(null);
    try {
      const result = await adjustInventory(tenant, {
        locationId,
        reason,
        note,
        changes: pending.map(([itemId, e]) => ({
          inventoryItemId: Number(itemId),
          ...parseAvailableInput(e.text)!,
          compareQuantity: e.original,
        })),
      });
      setSaved({ forPage: page, levels: Object.fromEntries(result.levels.map((l) => [l.inventoryItemId, l])) });
      setEdits({});
      setNote('');
      // Si la bodega abastece tiendas de Shopify, el cambio se envía solo en unos segundos (ver Movimientos).
      setToast(`${pending.length} cambio${pending.length === 1 ? '' : 's'} guardado${pending.length === 1 ? '' : 's'}. Si la bodega abastece una tienda de Shopify, se enviará en unos segundos (ver Movimientos).`);
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudo guardar el ajuste');
    } finally {
      setSaving(false);
    }
  };

  const preview = (e: Edit | undefined) => {
    const parsed = e && parseAvailableInput(e.text);
    if (!e || !parsed) return null;
    return 'delta' in parsed ? e.original + parsed.delta : parsed.quantity;
  };

  const columns: Column<InventoryRow>[] = [
    {
      key: 'product',
      header: 'Producto',
      minWidth: 240,
      // Como en Shopify: miniatura, producto y la variante como etiqueta.
      render: (r) => (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Avatar
            variant="rounded"
            src={r.imageUrl ? mediaSrc(r.imageUrl) : undefined}
            alt=""
            sx={{ width: 40, height: 40, bgcolor: 'action.hover', color: 'text.disabled', border: 1, borderColor: 'divider', '& img': { objectFit: 'contain' } }}
          >
            <ImageOutlinedIcon fontSize="small" />
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <TextLink href={`${shopPath}/products/${r.productId}`} variant="body2" sx={{ fontWeight: 500, display: 'block' }}>
              {r.productTitle}
            </TextLink>
            {r.variantTitle && <Chip size="small" label={r.variantTitle} sx={{ mt: 0.5, height: 22, borderRadius: 1.5 }} />}
          </Box>
        </Stack>
      ),
    },
    {
      key: 'sku',
      header: 'SKU',
      render: (r) =>
        r.sku ?? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Sin SKU
          </Typography>
        ),
    },
    {
      key: 'unavailable',
      header: <Tooltip title="Reservado, dañado, stock de seguridad o en control de calidad"><span>No disponible</span></Tooltip>,
      align: 'right',
      render: (r) => r.unavailable,
    },
    {
      key: 'committed',
      header: <Tooltip title="Vendido en pedidos aún no despachados"><span>Comprometido</span></Tooltip>,
      align: 'right',
      render: (r) => r.committed,
    },
    {
      key: 'available',
      header: 'Disponible',
      align: 'right',
      minWidth: editable ? 150 : undefined,
      render: (r) => {
        if (!editable) return <strong>{r.available}</strong>;
        const edit = edits[r.inventoryItemId];
        const result = preview(edit);
        const bad = !!edit && edit.text.trim() !== '' && result === null;
        return (
          <TextField
            size="small"
            value={edit?.text ?? String(r.available)}
            onChange={(e) => setEdit(r, e.target.value)}
            error={bad || (result !== null && result < 0)}
            helperText={
              bad ? 'Usa 12, +5 o -3' : result !== null && result !== r.available ? `Quedará en ${result}` : undefined
            }
            sx={{ width: 120 }}
            slotProps={{ htmlInput: { inputMode: 'numeric', style: { textAlign: 'right' }, 'aria-label': `Disponible de ${r.productTitle} ${r.variantTitle ?? ''}`.trim() } }}
          />
        );
      },
    },
    {
      key: 'onHand',
      header: (
        <Tooltip title="Unidades físicas en bodega (disponible + comprometido + no disponible)">
          <span>En existencias</span>
        </Tooltip>
      ),
      align: 'right',
      render: (r) => r.onHand,
    },
    {
      key: 'incoming',
      header: (
        <Tooltip title="En camino a la bodega (órdenes de compra y transferencias). No suma a las existencias.">
          <span>Por recibir</span>
        </Tooltip>
      ),
      align: 'right',
      render: (r) => r.incoming,
    },
    {
      key: 'where',
      header: 'Dónde está',
      minWidth: 200,
      // Solo en "Todas las bodegas": el total se reparte entre bodegas (al ver una, sobra).
      hidden: locationId !== null,
      render: (r) => {
        const withStock = r.levels.filter((l) => l.available !== 0);
        if (withStock.length === 0) {
          return (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Sin stock en ninguna bodega
            </Typography>
          );
        }
        return withStock.map((l) => (
          <Typography key={l.locationId} variant="body2" sx={{ whiteSpace: 'nowrap' }}>
            {locations.find((x) => x.id === l.locationId)?.name ?? 'Bodega inactiva'}: <strong>{l.available}</strong>
          </Typography>
        ));
      },
    },
  ];

  return (
    <Stack spacing={2}>
      {locationId === null && (
        <Alert severity="info" variant="outlined">
          Estás viendo la suma de todas las bodegas (en “Dónde está”, cuánto hay en cada una). Elige una bodega arriba para ajustar su stock.
        </Alert>
      )}
      {editable && (
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Escribe la nueva cantidad (ej. <strong>12</strong>) o un ajuste (<strong>+5</strong>, <strong>-3</strong>) y guarda los cambios.
        </Typography>
      )}
      <TableSearch placeholder="Buscar por producto, variante o SKU…" />
      <DataTable
        columns={columns}
        data={{ ...page, items: page.items.map(shown) }}
        getRowId={(r) => r.inventoryItemId}
        searchQuery={searchQuery}
        emptyMessage="No hay productos que controlen stock. Actívalo en la ficha del producto (Inventario → Controlar cantidad)."
        aria-label="Stock"
      />

      {/* Barra de cambios sin guardar (como en Shopify). */}
      {pending.length > 0 && (
        <Paper
          elevation={6}
          sx={{ position: 'sticky', bottom: 16, p: 2, display: 'flex', flexWrap: 'wrap', gap: 1.5, alignItems: 'center', zIndex: 2 }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600, mr: 'auto' }}>
            {pending.length} cambio{pending.length === 1 ? '' : 's'} sin guardar
          </Typography>
          <TextField select size="small" label="Motivo" value={reason} onChange={(e) => setReason(e.target.value as Exclude<AdjustmentReason, 'initial'>)} sx={{ minWidth: 210 }}>
            {MANUAL_ADJUSTMENT_REASONS.map((r) => (
              <MenuItem key={r} value={r}>
                {REASON_LABELS[r]}
              </MenuItem>
            ))}
          </TextField>
          <TextField size="small" label="Nota (opcional)" value={note} onChange={(e) => setNote(e.target.value)} sx={{ minWidth: 200 }} />
          <Button color="inherit" onClick={() => setEdits({})} disabled={saving}>
            Descartar
          </Button>
          <Button variant="contained" onClick={save} loading={saving} disabled={invalid.length > 0}>
            Guardar
          </Button>
          {error && (
            <Alert
              severity="error"
              sx={{ width: '100%' }}
              action={
                <Button color="inherit" size="small" onClick={() => { setEdits({}); setError(null); router.refresh(); }}>
                  Recargar
                </Button>
              }
            >
              {error}
            </Alert>
          )}
        </Paper>
      )}
    </Stack>
  );
}
