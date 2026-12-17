'use client';

import type { Paginated, SegmentListItem, SEGMENT_SORTS } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import { useTableParams } from '@/components/data-table/useTableParams';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { deleteSegments } from '../api/segments.api';
import { activityText, CreatedBy, percentText } from '../segment-labels';

type Sort = (typeof SEGMENT_SORTS)[number];

const SORTS: { value: Sort; label: string }[] = [
  { value: '-activity', label: 'Última actividad (reciente primero)' },
  { value: 'activity', label: 'Última actividad (antigua primero)' },
  { value: 'name', label: 'Nombre (A-Z)' },
  { value: '-name', label: 'Nombre (Z-A)' },
];

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers/segments */
  basePath: string;
  page: Paginated<SegmentListItem>;
  sort: Sort;
  /** Tienda elegida arriba; null = todas. */
  shopName: string | null;
  searchQuery?: string;
  canWrite: boolean;
};

/** Segmentos de clientes, como en Shopify: nombre, % de clientes, última actividad y quién lo creó. */
export default function SegmentsTable({ tenant, basePath, page, sort, shopName, searchQuery, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  const { setParams } = useTableParams();
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [confirm, setConfirm] = useState<SegmentListItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La selección es de la página visible: al cambiar de página o filtro se descarta.
  const [selectionPage, setSelectionPage] = useState(page);
  if (selectionPage !== page) {
    setSelectionPage(page);
    setSelected(new Set());
  }

  const remove = async (list: SegmentListItem[]) => {
    setBusy(true);
    setError(null);
    try {
      const { affected } = await deleteSegments(
        tenant,
        list.map((s) => s.id),
      );
      notify(`${affected} ${affected === 1 ? 'segmento eliminado' : 'segmentos eliminados'}`);
      setConfirm(null);
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron eliminar');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<SegmentListItem>[] = [
    {
      key: 'name',
      header: 'Nombre',
      minWidth: 240,
      render: (s) => (
        <TextLink href={`${basePath}/${s.id}`} variant="body2" sx={{ fontWeight: 500 }}>
          {s.name}
        </TextLink>
      ),
    },
    {
      key: 'percent',
      header: '% de clientes',
      align: 'right',
      nowrap: true,
      render: (s) =>
        s.stats ? (
          percentText(s.stats.percent)
        ) : (
          <Tooltip title="Usa filtros que solo Shopify puede contar (pedidos, carritos…)">
            <Typography variant="body2" component="span" sx={{ color: 'text.secondary' }}>
              —
            </Typography>
          </Tooltip>
        ),
    },
    { key: 'activity', header: 'Última actividad', nowrap: true, render: (s) => (hydrated ? activityText(s) : '') },
    { key: 'createdBy', header: 'Creado por', nowrap: true, render: (s) => <CreatedBy creator={s.createdBy} /> },
    {
      key: 'shop',
      header: 'Tienda',
      hidden: !!shopName,
      render: (s) =>
        s.shop ? (
          <Chip size="small" variant="outlined" label={s.shop.name} />
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Solo en el ERP
          </Typography>
        ),
    },
  ];

  const noneAtAll = page.total === 0 && !searchQuery;

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 260px' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <GroupsOutlinedIcon sx={{ color: 'text.secondary' }} />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              Segmentos
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {shopName ? `Grupos de clientes de la tienda ${shopName}` : 'Grupos de clientes según sus datos: pedidos, gasto, suscripciones, etiquetas, ubicación…'}
          </Typography>
        </Box>
        {canWrite && (
          <LinkButton href={`${basePath}/new`} variant="contained" startIcon={<AddIcon />}>
            Segmento
          </LinkButton>
        )}
      </Stack>

      {noneAtAll ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <GroupsOutlinedIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="h2" sx={{ mt: 1 }}>
            Aún no hay segmentos
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Llegan con la sincronización de tus tiendas, o crea uno con una condición (ej. clientes con al menos 1 pedido).
          </Typography>
        </Paper>
      ) : (
        <>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box sx={{ flex: 1 }}>
              <TableSearch placeholder="Buscar segmentos" />
            </Box>
            <Tooltip title="Ordenar">
              <IconButton aria-label="Ordenar" onClick={(e) => setSortAnchor(e.currentTarget)}>
                <SwapVertIcon />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={sortAnchor} open={!!sortAnchor} onClose={() => setSortAnchor(null)}>
              {SORTS.map((o) => (
                <MenuItem
                  key={o.value}
                  selected={o.value === sort}
                  onClick={() => {
                    setSortAnchor(null);
                    setParams({ sort: o.value === '-activity' ? undefined : o.value, page: 1 });
                  }}
                >
                  <ListItemIcon>{o.value === sort && <CheckIcon fontSize="small" />}</ListItemIcon>
                  {o.label}
                </MenuItem>
              ))}
            </Menu>
          </Stack>
          <DataTable
            columns={columns}
            data={page}
            getRowId={(s) => s.id}
            searchQuery={searchQuery}
            emptyMessage="Aún no hay segmentos."
            aria-label="Segmentos"
            selection={
              canWrite
                ? {
                    selected,
                    onChange: setSelected,
                    rowLabel: (s) => s.name,
                    actions: (
                      <Button size="small" color="error" disabled={busy} onClick={() => setConfirm(page.items.filter((s) => selected.has(s.id)))}>
                        Eliminar
                      </Button>
                    ),
                  }
                : undefined
            }
          />
        </>
      )}
      <ConfirmDialog
        item={confirm}
        title={(list) => `¿Eliminar ${list.length} ${list.length === 1 ? 'segmento' : 'segmentos'}?`}
        description={(list) =>
          list.some((s) => s.shop) ? 'También se eliminarán en su tienda Shopify. Los clientes no se eliminan.' : 'Los clientes no se eliminan.'
        }
        confirmLabel="Eliminar"
        busy={busy}
        error={error}
        onConfirm={(list) => void remove(list)}
        onCancel={() => {
          setConfirm(null);
          setError(null);
        }}
      />
    </Stack>
  );
}
