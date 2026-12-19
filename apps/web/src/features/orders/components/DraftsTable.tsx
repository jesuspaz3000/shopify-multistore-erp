'use client';

import { DRAFT_ORDER_TAB_LABELS, DRAFT_ORDER_TABS, type DraftOrderListItem, type DraftOrdersPage, type DraftOrderTab } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import { useTableParams } from '@/components/data-table/useTableParams';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import { useHydrated } from '@/lib/use-hydrated';
import { draftsExportUrl } from '../api/orders.api';
import { DraftStatusBadge, money, orderDate } from '../order-labels';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/orders */
  ordersPath: string;
  page: DraftOrdersPage;
  tab: DraftOrderTab;
  shopHandle: string | undefined;
  shopName: string | null;
  searchQuery?: string;
  canCreate: boolean;
};

/** Borradores (pedidos preliminares), como en Shopify: los completados ya son pedidos y se ven atenuados. */
export default function DraftsTable({ tenant, ordersPath, page, tab, shopHandle, shopName, searchQuery, canCreate }: Props) {
  const { setParams } = useTableParams();
  const hydrated = useHydrated();
  const muted = (d: DraftOrderListItem) => (d.status === 'COMPLETED' ? { color: 'text.secondary' } : {});

  const columns: Column<DraftOrderListItem>[] = [
    {
      key: 'name',
      header: 'Pedido preliminar',
      nowrap: true,
      render: (d) => (
        <TextLink href={`${ordersPath}/drafts/${d.id}`} variant="body2" sx={{ fontWeight: 600, ...muted(d) }}>
          {d.name}
        </TextLink>
      ),
    },
    { key: 'po', header: 'Número de orden de compra', nowrap: true, render: (d) => d.poNumber ?? '' },
    {
      key: 'date',
      header: 'Fecha',
      nowrap: true,
      render: (d) => (
        <Box component="span" sx={muted(d)}>
          {hydrated ? orderDate(d.updatedAt) : '…'}
        </Box>
      ),
    },
    {
      key: 'customer',
      header: 'Cliente',
      render: (d) =>
        d.customer ? (
          <Box>
            <Typography variant="body2">{d.customer}</Typography>
            {d.company && (
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {d.company}
              </Typography>
            )}
          </Box>
        ) : (
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Sin cliente
          </Typography>
        ),
    },
    { key: 'status', header: 'Estado', nowrap: true, render: (d) => <DraftStatusBadge status={d.status} /> },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      nowrap: true,
      render: (d) => (
        <Box component="span" sx={muted(d)}>
          {money(d.total.amount, d.total.currency)} {d.total.currency}
        </Box>
      ),
    },
    { key: 'shop', header: 'Tienda', hidden: !!shopName, nowrap: true, render: (d) => <Chip size="small" variant="outlined" label={d.shop.name} /> },
  ];

  const noneAtAll = page.total === 0 && !searchQuery && tab === 'all' && !page.missingScope.length && !page.failed.length;

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 260px' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <EditNoteOutlinedIcon sx={{ color: 'text.secondary' }} />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              Borradores
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Pedidos preliminares {shopName ? `de la tienda ${shopName}` : 'de tus tiendas'}: se convierten en pedidos al cobrarlos o marcarlos con el pago pendiente
          </Typography>
        </Box>
        <Stack direction="row" spacing={1}>
          {!noneAtAll && (
            <Button variant="outlined" startIcon={<FileDownloadOutlinedIcon />} href={draftsExportUrl(tenant, { shop: shopHandle, tab, q: searchQuery })} download>
              Exportar
            </Button>
          )}
          {canCreate && (
            <LinkButton variant="contained" startIcon={<AddIcon />} href={`${ordersPath}/new`}>
              Pedido
            </LinkButton>
          )}
        </Stack>
      </Stack>

      {page.missingScope.length > 0 && (
        <Alert severity="warning">
          {page.missingScope.map((s) => s.name).join(', ')}: la app de Shopify aún no tiene permiso para los borradores. Agrega read_draft_orders y write_draft_orders en Shopify Dev,
          publica la versión y pulsa Actualizar en Configuración → Tiendas.
        </Alert>
      )}
      {page.failed.map((f) => (
        <Alert key={f.id} severity="error">
          {f.name}: no se pudieron leer sus borradores de Shopify ({f.message}). Vuelve a intentarlo en unos minutos.
        </Alert>
      ))}

      {noneAtAll ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <EditNoteOutlinedIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="h2" sx={{ mt: 1 }}>
            Aún no hay borradores
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Al crear un pedido puedes guardarlo como borrador y terminarlo después.
          </Typography>
        </Paper>
      ) : (
        <>
          <TableSearch placeholder="Buscar por número, cliente o etiqueta" />
          <Tabs
            value={tab}
            onChange={(_, v: DraftOrderTab) => setParams({ tab: v === 'all' ? undefined : v, page: 1 })}
            variant="scrollable"
            allowScrollButtonsMobile
            aria-label="Filtrar borradores"
            sx={{ minHeight: 40, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minHeight: 40, textTransform: 'none' } }}
          >
            {DRAFT_ORDER_TABS.map((t) => (
              <Tab key={t} value={t} label={DRAFT_ORDER_TAB_LABELS[t]} />
            ))}
          </Tabs>
          <DataTable
            columns={columns}
            data={page}
            getRowId={(d) => d.id}
            searchQuery={searchQuery}
            emptyMessage={tab === 'all' ? 'Aún no hay borradores.' : 'No hay borradores en esta pestaña.'}
            aria-label="Borradores"
          />
        </>
      )}
    </Stack>
  );
}
