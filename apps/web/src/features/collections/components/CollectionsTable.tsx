'use client';

import type { CollectionListItem, CollectionType, Paginated } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableFilterSelect from '@/components/data-table/TableFilterSelect';
import TableSearch from '@/components/data-table/TableSearch';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import { mediaSrc } from '@/features/products/api/media.api';
import { ApiError } from '@/lib/http';
import ShopifySyncButton from '@/features/shops/components/ShopifySyncButton';
import { useUiStore } from '@/stores/UiStoreProvider';
import { deleteCollections } from '../api/collections.api';
import { conditionText } from '../collection-labels';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/products/collections */
  basePath: string;
  page: Paginated<CollectionListItem>;
  /** Tienda elegida arriba; null = todas. */
  shopName: string | null;
  searchQuery?: string;
  type?: CollectionType;
  canWrite: boolean;
  /** Tiendas conectadas que el botón "Sincronizar" revisa (vacío = sin botón). */
  syncShops: { id: number; name: string }[];
};

const TYPES = [
  { value: 'SMART', label: 'Con condiciones' },
  { value: 'MANUAL', label: 'Manuales' },
];

/** Las primeras condiciones, una por línea. */
function Conditions({ collection: c }: { collection: CollectionListItem }) {
  if (c.conditions.length === 0) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {c.shopifyManaged ? 'Definidas en Shopify' : '—'}
      </Typography>
    );
  }
  const shown = c.conditions.slice(0, 2);
  const rest = c.conditions.length - shown.length;
  return (
    <>
      {shown.map((x, i) => (
        <Typography key={i} variant="body2">
          {i > 0 && (c.matchType === 'ALL' ? 'y ' : 'o ')}
          {conditionText(x, c.currency, c.categoryNames)}
        </Typography>
      ))}
      {rest > 0 && (
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          y {rest} más
        </Typography>
      )}
    </>
  );
}

/** Lista de colecciones, como en Shopify: imagen, nombre, productos, condiciones y tiendas. */
export default function CollectionsTable({ tenant, basePath, page, shopName, searchQuery, type, canWrite, syncShops }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [confirm, setConfirm] = useState<CollectionListItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La selección es de la página visible: al cambiar de página o filtro se descarta.
  const [selectionPage, setSelectionPage] = useState(page);
  if (selectionPage !== page) {
    setSelectionPage(page);
    setSelected(new Set());
  }

  const remove = async (list: CollectionListItem[]) => {
    setBusy(true);
    setError(null);
    try {
      const { affected } = await deleteCollections(
        tenant,
        list.map((c) => c.id),
      );
      notify(`${affected} ${affected === 1 ? 'colección eliminada' : 'colecciones eliminadas'}`);
      setConfirm(null);
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron eliminar');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<CollectionListItem>[] = [
    {
      key: 'title',
      header: 'Título',
      minWidth: 240,
      render: (c) => (
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Avatar
            variant="rounded"
            src={c.imageUrl ? mediaSrc(c.imageUrl) : undefined}
            alt=""
            sx={{ width: 40, height: 40, bgcolor: 'action.hover', color: 'text.disabled', border: 1, borderColor: 'divider' }}
          >
            <ImageOutlinedIcon fontSize="small" />
          </Avatar>
          <TextLink href={`${basePath}/${c.id}`} variant="body2" sx={{ fontWeight: 500 }}>
            {c.title}
          </TextLink>
        </Stack>
      ),
    },
    { key: 'products', header: 'Productos', render: (c) => c.productsCount },
    { key: 'conditions', header: 'Condiciones', minWidth: 240, render: (c) => <Conditions collection={c} /> },
    {
      key: 'shops',
      header: 'Tienda',
      // Con una tienda elegida sobra: todas son de esa tienda.
      hidden: !!shopName,
      render: (c) =>
        c.shops.length === 0 ? (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Sin tienda
          </Typography>
        ) : (
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
            {c.shops.map((s) => (
              <Chip key={s.id} size="small" variant="outlined" label={s.name} />
            ))}
          </Stack>
        ),
    },
  ];

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 260px' }}>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Colecciones
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {shopName ? `De la tienda ${shopName}` : 'Agrupan productos para mostrarlos juntos en tus tiendas.'}
          </Typography>
        </Box>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          <ShopifySyncButton tenant={tenant} shops={syncShops} />
          {canWrite && (
            <LinkButton href={`${basePath}/new`} variant="contained" startIcon={<AddIcon />}>
              Agregar colección
            </LinkButton>
          )}
        </Stack>
      </Stack>
      <Stack direction="row" spacing={1.5}>
        <TableSearch placeholder="Buscar por nombre…" />
        <TableFilterSelect param="type" label="Tipo" options={TYPES} allLabel="Todas" />
      </Stack>
      <DataTable
        columns={columns}
        data={page}
        getRowId={(c) => c.id}
        searchQuery={searchQuery}
        emptyMessage={type ? 'No hay colecciones de ese tipo.' : shopName ? `“${shopName}” aún no tiene colecciones.` : 'Aún no hay colecciones.'}
        aria-label="Colecciones"
        selection={
          canWrite
            ? {
                selected,
                onChange: setSelected,
                rowLabel: (c) => c.title,
                actions: (
                  <Button size="small" color="error" disabled={busy} onClick={() => setConfirm(page.items.filter((c) => selected.has(c.id)))}>
                    Eliminar
                  </Button>
                ),
              }
            : undefined
        }
      />
      <ConfirmDialog
        item={confirm}
        title={(list) => `¿Eliminar ${list.length} ${list.length === 1 ? 'colección' : 'colecciones'}?`}
        description={(list) =>
          list.some((c) => c.shops.length > 0)
            ? 'También se eliminarán en las tiendas Shopify donde están. Sus productos no se eliminan.'
            : 'Sus productos no se eliminan.'
        }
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
