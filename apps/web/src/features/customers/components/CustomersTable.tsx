'use client';

import type { CustomerListItem, Paginated, ShopOptionResponse } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlineOutlined';
import StickyNote2OutlinedIcon from '@mui/icons-material/StickyNote2Outlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import ShopifySyncButton from '@/features/shops/components/ShopifySyncButton';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { deleteCustomers } from '../api/customers.api';
import { EMAIL_MARKETING_LABELS, locationText, moneyText } from '../customer-labels';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers */
  basePath: string;
  page: Paginated<CustomerListItem>;
  /** Tienda elegida arriba; null = todas. */
  shopName: string | null;
  searchQuery?: string;
  canWrite: boolean;
  /** Tiendas conectadas que el botón "Sincronizar" revisa (vacío = sin botón). */
  syncShops: Pick<ShopOptionResponse, 'id' | 'name'>[];
  /** Alguna tienda conectada aún no da permiso para leer clientes. */
  missingCustomerScopes: string[];
};

/** Lista de clientes, como en Shopify: nombre, suscripción por email, ubicación, pedidos e importe gastado. */
export default function CustomersTable({ tenant, basePath, page, shopName, searchQuery, canWrite, syncShops, missingCustomerScopes }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [selected, setSelected] = useState<Set<string | number>>(new Set());
  const [confirm, setConfirm] = useState<CustomerListItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // La selección es de la página visible: al cambiar de página o filtro se descarta.
  const [selectionPage, setSelectionPage] = useState(page);
  if (selectionPage !== page) {
    setSelectionPage(page);
    setSelected(new Set());
  }

  const remove = async (list: CustomerListItem[]) => {
    setBusy(true);
    setError(null);
    try {
      const { affected } = await deleteCustomers(
        tenant,
        list.map((c) => c.id),
      );
      notify(`${affected} ${affected === 1 ? 'cliente eliminado' : 'clientes eliminados'}`);
      setConfirm(null);
      setSelected(new Set());
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudieron eliminar');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<CustomerListItem>[] = [
    {
      key: 'name',
      header: 'Nombre del cliente',
      minWidth: 220,
      render: (c) => (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <TextLink href={`${basePath}/${c.id}`} variant="body2" sx={{ fontWeight: 500 }}>
            {c.displayName}
          </TextLink>
          {c.hasNote && (
            <Tooltip title="Tiene notas">
              <StickyNote2OutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} aria-label="Tiene notas" />
            </Tooltip>
          )}
        </Stack>
      ),
    },
    {
      key: 'email',
      header: 'Suscripción por email',
      nowrap: true,
      render: (c) => {
        const l = EMAIL_MARKETING_LABELS[c.emailMarketingState ?? 'NOT_SUBSCRIBED'];
        return <Chip size="small" label={l.label} color={l.color} variant={c.emailMarketingState === 'SUBSCRIBED' ? 'filled' : 'outlined'} />;
      },
    },
    { key: 'location', header: 'Ubicación', minWidth: 160, render: (c) => locationText(c) || '—' },
    { key: 'orders', header: 'Pedidos', align: 'right', render: (c) => c.numberOfOrders },
    { key: 'spent', header: 'Importe gastado', align: 'right', nowrap: true, render: (c) => moneyText(c.amountSpent, c.currency) },
    {
      key: 'shop',
      header: 'Tienda',
      // Con una tienda elegida sobra: todos son de esa tienda.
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
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Clientes
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {shopName ? `De la tienda ${shopName}` : 'Los clientes de todas tus tiendas y los que creaste en el ERP.'}
          </Typography>
        </Box>
        <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
          <ShopifySyncButton tenant={tenant} shops={syncShops} />
          {canWrite && (
            <LinkButton href={`${basePath}/new`} variant="contained" startIcon={<AddIcon />}>
              Agregar cliente
            </LinkButton>
          )}
        </Stack>
      </Stack>

      {missingCustomerScopes.length > 0 && (
        <Paper variant="outlined" sx={{ p: 2, borderColor: 'warning.main' }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            Para traer los clientes de {missingCustomerScopes.join(', ')} hay que darle permiso a la app en Shopify
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
            En el Dev Dashboard de Shopify, abre tu app: agrega los permisos <code>read_customers</code> y <code>write_customers</code>, y en Settings → Access
            requests pide el acceso a los datos protegidos de clientes (nombre, email, teléfono y dirección). Publica la nueva versión y luego, en Configuración →
            Tiendas, actualiza la tienda.
          </Typography>
        </Paper>
      )}

      {noneAtAll ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <PersonOutlineIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="h2" sx={{ mt: 1 }}>
            Aún no hay clientes
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Llegan solos desde tus tiendas de Shopify, o agrégalos a mano.
          </Typography>
        </Paper>
      ) : (
        <>
          <TableSearch placeholder="Buscar clientes por nombre, email o teléfono…" />
          <DataTable
            columns={columns}
            data={page}
            getRowId={(c) => c.id}
            searchQuery={searchQuery}
            emptyMessage="Aún no hay clientes."
            aria-label="Clientes"
            selection={
              canWrite
                ? {
                    selected,
                    onChange: setSelected,
                    rowLabel: (c) => c.displayName,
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
        title={(list) => `¿Eliminar ${list.length} ${list.length === 1 ? 'cliente' : 'clientes'}?`}
        description={(list) =>
          list.some((c) => c.shop) ? 'También se eliminarán en su tienda Shopify. Esta acción no se puede deshacer.' : 'Esta acción no se puede deshacer.'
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
