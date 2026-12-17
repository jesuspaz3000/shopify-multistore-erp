'use client';

import type { COMPANY_SORTS, CompanyListItem, Paginated } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import BusinessCenterOutlinedIcon from '@mui/icons-material/BusinessCenterOutlined';
import CheckIcon from '@mui/icons-material/Check';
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
import { useUiStore } from '@/stores/UiStoreProvider';
import { deleteCompanies } from '../api/companies.api';
import { ApprovalChip, locationsText, moneyText, ordersText } from '../company-labels';

type Sort = (typeof COMPANY_SORTS)[number];

const SORTS: { value: Sort; label: string }[] = [
  { value: 'name', label: 'Empresa (A-Z)' },
  { value: '-name', label: 'Empresa (Z-A)' },
  { value: '-orders', label: 'Total de pedidos (mayor primero)' },
  { value: 'orders', label: 'Total de pedidos (menor primero)' },
  { value: '-spent', label: 'Ingresos totales (mayor primero)' },
  { value: 'spent', label: 'Ingresos totales (menor primero)' },
];

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers/companies */
  basePath: string;
  page: Paginated<CompanyListItem>;
  sort: Sort;
  /** Tienda elegida arriba; null = todas. */
  shopName: string | null;
  searchQuery?: string;
  canWrite: boolean;
};

/** Empresas (Shopify B2B), como en Shopify: pedidos aprobados, sucursales, contacto principal, pedidos e ingresos. */
export default function CompaniesTable({ tenant, basePath, page, sort, shopName, searchQuery, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const { setParams } = useTableParams();
  const [sortAnchor, setSortAnchor] = useState<HTMLElement | null>(null);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [confirm, setConfirm] = useState<CompanyListItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La selección es de la página visible: al cambiar de página o filtro se descarta.
  const [selectionPage, setSelectionPage] = useState(page);
  if (selectionPage !== page) {
    setSelectionPage(page);
    setSelected(new Set());
  }

  const remove = async (list: CompanyListItem[]) => {
    setBusy(true);
    setError(null);
    try {
      const { affected } = await deleteCompanies(
        tenant,
        list.map((c) => c.id),
      );
      notify(`${affected} ${affected === 1 ? 'empresa eliminada' : 'empresas eliminadas'}`);
      setConfirm(null);
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron eliminar');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<CompanyListItem>[] = [
    {
      key: 'name',
      header: 'Empresa',
      minWidth: 200,
      render: (c) => (
        <TextLink href={`${basePath}/${c.id}`} variant="body2" sx={{ fontWeight: 500 }}>
          {c.name}
        </TextLink>
      ),
    },
    { key: 'approved', header: 'Pedidos', nowrap: true, render: (c) => <ApprovalChip approved={c.approved} /> },
    { key: 'locations', header: 'Sucursales', nowrap: true, render: (c) => locationsText(c.locationsCount) },
    {
      key: 'mainContact',
      header: 'Contacto principal',
      nowrap: true,
      render: (c) =>
        c.mainContact ? (
          c.mainContact.name
        ) : (
          <Typography variant="body2" component="span" sx={{ color: 'text.secondary' }}>
            Sin contacto principal
          </Typography>
        ),
    },
    {
      key: 'orders',
      header: 'Total de pedidos',
      nowrap: true,
      render: (c) => (
        <Typography variant="body2" component="span" sx={{ fontWeight: 600 }}>
          {ordersText(c.ordersCount)}
        </Typography>
      ),
    },
    { key: 'spent', header: 'Ingresos totales', align: 'right', nowrap: true, render: (c) => moneyText(c.totalSpent, c.currency) },
    {
      key: 'shop',
      header: 'Tienda',
      hidden: !!shopName,
      render: (c) =>
        c.shop ? (
          <Chip size="small" variant="outlined" label={c.shop.name} />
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
            <BusinessCenterOutlinedIcon sx={{ color: 'text.secondary' }} />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              Empresas
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {shopName ? `Clientes B2B de la tienda ${shopName}` : 'Clientes B2B: empresas, sus sucursales y los clientes que compran para ellas'}
          </Typography>
        </Box>
        {canWrite && (
          <LinkButton href={`${basePath}/new`} variant="contained" startIcon={<AddIcon />}>
            Empresa
          </LinkButton>
        )}
      </Stack>

      {noneAtAll ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <BusinessCenterOutlinedIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="h2" sx={{ mt: 1 }}>
            Aún no hay empresas
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Llegan con la sincronización de tus tiendas (Shopify B2B), o crea una con su primera sucursal.
          </Typography>
        </Paper>
      ) : (
        <>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <Box sx={{ flex: 1 }}>
              <TableSearch placeholder="Buscar empresas" />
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
                    setParams({ sort: o.value === 'name' ? undefined : o.value, page: 1 });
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
            getRowId={(c) => c.id}
            searchQuery={searchQuery}
            emptyMessage="Aún no hay empresas."
            aria-label="Empresas"
            selection={
              canWrite
                ? {
                    selected,
                    onChange: setSelected,
                    rowLabel: (c) => c.name,
                    actions: (
                      <Button size="small" color="error" disabled={busy} onClick={() => setConfirm(page.items.filter((c) => selected.has(c.id)))}>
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
        title={(list) => `¿Eliminar ${list.length} ${list.length === 1 ? 'empresa' : 'empresas'}?`}
        description={(list) =>
          list.some((c) => c.shop)
            ? 'También se eliminarán en su tienda Shopify, con sus sucursales. Los clientes no se eliminan.'
            : 'Se eliminan con sus sucursales. Los clientes no se eliminan.'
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
