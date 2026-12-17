'use client';

import { DISCOUNT_METHOD_LABELS, type DiscountListItem, type DiscountsPage, type DiscountStatusFilter } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import DiscountOutlinedIcon from '@mui/icons-material/DiscountOutlined';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import { useTableParams } from '@/components/data-table/useTableParams';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import TextLink from '@/components/ui/TextLink';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { bulkDiscounts } from '../api/discounts.api';
import { CombinesIcons, DiscountStatusChip, DiscountTypeIcon, ELIGIBILITY_LABELS, typeListLabel } from '../discount-labels';
import DiscountTypeDialog from './DiscountTypeDialog';

const TABS: { value: DiscountStatusFilter; label: string }[] = [
  { value: 'all', label: 'Todos' },
  { value: 'active', label: 'Activos' },
  { value: 'scheduled', label: 'Programados' },
  { value: 'expired', label: 'Caducados' },
];

type Action = 'ACTIVATE' | 'DEACTIVATE' | 'DELETE';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/marketing/discounts */
  basePath: string;
  page: DiscountsPage;
  status: DiscountStatusFilter;
  /** Tienda elegida arriba; null = todas. */
  shopName: string | null;
  searchQuery?: string;
  canWrite: boolean;
  /** Hay al menos una tienda conectada donde crear. */
  canCreate: boolean;
};

/** Descuentos, como en Shopify: título y resumen, estado, método, elegibilidad, tipo, combinaciones y usos. */
export default function DiscountsTable({ tenant, basePath, page, status, shopName, searchQuery, canWrite, canCreate }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const { setParams } = useTableParams();
  const [typeOpen, setTypeOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [confirm, setConfirm] = useState<{ action: Action; list: DiscountListItem[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectionPage, setSelectionPage] = useState(page);
  if (selectionPage !== page) {
    setSelectionPage(page);
    setSelected(new Set());
  }

  const run = async (action: Action, list: DiscountListItem[]) => {
    setBusy(true);
    setError(null);
    try {
      const { affected, failed } = await bulkDiscounts(tenant, { action, ids: list.map((d) => d.id) });
      const verb = action === 'DELETE' ? 'eliminado' : action === 'ACTIVATE' ? 'activado' : 'desactivado';
      if (affected) notify(`${affected} ${affected === 1 ? `descuento ${verb}` : `descuentos ${verb}s`}`);
      if (failed.length) {
        const names = failed.map((f) => list.find((d) => d.id === f.id)?.title ?? f.id);
        setError(`No se pudo con ${names.join(', ')}: ${failed[0]!.message}`);
        if (!affected) return;
      }
      setConfirm(null);
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo completar la acción');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<DiscountListItem>[] = [
    {
      key: 'title',
      header: 'Título',
      minWidth: 260,
      render: (d) => (
        <Box sx={{ maxWidth: 340 }}>
          <TextLink href={`${basePath}/${d.id}`} variant="body2" sx={{ fontWeight: 600 }}>
            {d.title}
          </TextLink>
          {d.summary && (
            <Typography variant="body2" sx={{ color: 'text.secondary', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {d.summary}
            </Typography>
          )}
        </Box>
      ),
    },
    { key: 'status', header: 'Estado', nowrap: true, render: (d) => <DiscountStatusChip status={d.status} /> },
    { key: 'method', header: 'Método', nowrap: true, render: (d) => DISCOUNT_METHOD_LABELS[d.method] },
    {
      key: 'eligibility',
      header: 'Elegibilidad',
      render: (d) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <PersonOutlineIcon fontSize="small" />
          <span>{ELIGIBILITY_LABELS[d.eligibility]}</span>
        </Stack>
      ),
    },
    {
      key: 'type',
      header: 'Tipo',
      render: (d) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <DiscountTypeIcon type={d.type} />
          <span>{typeListLabel(d.type)}</span>
        </Stack>
      ),
    },
    { key: 'combines', header: 'Combinaciones', nowrap: true, render: (d) => <CombinesIcons value={d.combinesWith} /> },
    { key: 'used', header: 'Usado', align: 'right', nowrap: true, render: (d) => d.usageCount.toLocaleString('es') },
    { key: 'shop', header: 'Tienda', hidden: !!shopName, nowrap: true, render: (d) => <Chip size="small" variant="outlined" label={d.shop.name} /> },
  ];

  const noneAtAll = page.total === 0 && !searchQuery && status === 'all' && !page.missingScope.length && !page.failed.length;
  const chosen = () => page.items.filter((d) => selected.has(d.id));

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 260px' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <DiscountOutlinedIcon sx={{ color: 'text.secondary' }} />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              Descuentos
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {shopName ? `Descuentos de la tienda ${shopName}, leídos de Shopify` : 'Descuentos de tus tiendas, leídos de Shopify'}
          </Typography>
        </Box>
        {canWrite && canCreate && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setTypeOpen(true)}>
            Descuento
          </Button>
        )}
      </Stack>

      {page.missingScope.length > 0 && (
        <Alert severity="warning">
          {page.missingScope.map((s) => s.name).join(', ')}: la app de Shopify aún no tiene permiso para los descuentos. Agrega read_discounts y write_discounts en Shopify Dev, publica la
          versión y pulsa Actualizar en Configuración → Tiendas.
        </Alert>
      )}
      {page.failed.map((f) => (
        <Alert key={f.id} severity="error">
          {f.name}: no se pudieron leer sus descuentos de Shopify ({f.message}). Vuelve a intentarlo en unos minutos.
        </Alert>
      ))}

      {noneAtAll ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <DiscountOutlinedIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="h2" sx={{ mt: 1 }}>
            Aún no hay descuentos
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Crea códigos de descuento o descuentos automáticos que se aplican en el pago.
          </Typography>
        </Paper>
      ) : (
        <>
          <TableSearch placeholder="Buscar descuentos" />
          <Tabs
            value={status}
            onChange={(_, v: DiscountStatusFilter) => setParams({ status: v === 'all' ? undefined : v, page: 1 })}
            variant="scrollable"
            allowScrollButtonsMobile
            aria-label="Filtrar por estado"
            sx={{ minHeight: 40, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minHeight: 40, textTransform: 'none' } }}
          >
            {TABS.map((t) => (
              <Tab key={t.value} value={t.value} label={t.label} />
            ))}
          </Tabs>
          <DataTable
            columns={columns}
            data={page}
            getRowId={(d) => d.id}
            searchQuery={searchQuery}
            emptyMessage={status === 'all' ? 'Aún no hay descuentos.' : 'No hay descuentos con este estado.'}
            aria-label="Descuentos"
            selection={
              canWrite
                ? {
                    selected,
                    onChange: setSelected,
                    rowLabel: (d) => d.title,
                    actions: (
                      <Stack direction="row" spacing={1}>
                        <Button size="small" disabled={busy} onClick={() => void run('ACTIVATE', chosen())}>
                          Activar
                        </Button>
                        <Button size="small" disabled={busy} onClick={() => setConfirm({ action: 'DEACTIVATE', list: chosen() })}>
                          Desactivar
                        </Button>
                        <Button size="small" color="error" disabled={busy} onClick={() => setConfirm({ action: 'DELETE', list: chosen() })}>
                          Eliminar
                        </Button>
                      </Stack>
                    ),
                  }
                : undefined
            }
          />
        </>
      )}
      {error && !confirm && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <DiscountTypeDialog open={typeOpen} onClose={() => setTypeOpen(false)} newPath={`${basePath}/new`} />
      <ConfirmDialog
        item={confirm}
        title={(c) =>
          `¿${c.action === 'DELETE' ? 'Eliminar' : 'Desactivar'} ${c.list.length} ${c.list.length === 1 ? 'descuento' : 'descuentos'}?`
        }
        description={(c) =>
          c.action === 'DELETE'
            ? 'Se eliminarán en Shopify. Esta acción no se puede deshacer.'
            : 'Terminarán ahora: los clientes ya no podrán usarlos. Puedes volver a activarlos después.'
        }
        confirmLabel={confirm?.action === 'DELETE' ? 'Eliminar' : 'Desactivar'}
        busy={busy}
        error={error}
        onConfirm={(c) => void run(c.action, c.list)}
        onCancel={() => {
          setConfirm(null);
          setError(null);
        }}
      />
    </Stack>
  );
}
