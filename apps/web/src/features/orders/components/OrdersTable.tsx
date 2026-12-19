'use client';

import {
  ORDER_DELIVERY_METHOD_LABELS,
  ORDER_METRIC_LABELS,
  ORDER_TAB_LABELS,
  ORDER_TABS,
  type OrderListItem,
  type OrderMetric,
  type OrderMetrics,
  type OrdersPage,
  type OrderTab,
} from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import Typography from '@mui/material/Typography';
import { SparkLineChart } from '@mui/x-charts/SparkLineChart';
import DataTable, { type Column } from '@/components/data-table/DataTable';
import TableSearch from '@/components/data-table/TableSearch';
import { useTableParams } from '@/components/data-table/useTableParams';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import { useHydrated } from '@/lib/use-hydrated';
import { ordersExportUrl } from '../api/orders.api';
import { DeliveryBadge, duration, FinancialBadge, FulfillmentBadge, itemsLabel, money, orderDate, ReturnBadge } from '../order-labels';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/orders */
  basePath: string;
  page: OrdersPage;
  /** null = no se pudieron leer (la lista se muestra igual). */
  metrics: OrderMetrics | null;
  tab: OrderTab;
  /** Handle de la tienda elegida arriba; undefined = todas. */
  shopHandle: string | undefined;
  shopName: string | null;
  searchQuery?: string;
  /** Puede crear pedidos (permiso y alguna tienda conectada). */
  canCreate: boolean;
};

/** Pedidos, como en Shopify: indicadores de hoy, pestañas, búsqueda y la tabla con los estados de pago y preparación. */
export default function OrdersTable({ tenant, basePath, page, metrics, tab, shopHandle, shopName, searchQuery, canCreate }: Props) {
  const { setParams } = useTableParams();
  const hydrated = useHydrated();

  const columns: Column<OrderListItem>[] = [
    {
      key: 'name',
      header: 'Pedido',
      nowrap: true,
      render: (o) => (
        <TextLink
          href={`${basePath}/${o.id}`}
          variant="body2"
          sx={{ fontWeight: 600, ...(o.cancelled ? { textDecoration: 'line-through', color: 'text.secondary' } : {}) }}
        >
          {o.name}
        </TextLink>
      ),
    },
    { key: 'date', header: 'Fecha', nowrap: true, render: (o) => (hydrated ? orderDate(o.createdAt) : '…') },
    { key: 'customer', header: 'Cliente', nowrap: true, render: (o) => o.customer ?? <Typography variant="body2" sx={{ color: 'text.secondary' }}>Sin cliente</Typography> },
    { key: 'fulfillBy', header: 'Preparar antes de', nowrap: true, render: (o) => (o.fulfillBy && hydrated ? orderDate(o.fulfillBy) : '') },
    { key: 'channel', header: 'Canal', nowrap: true, render: (o) => o.channel ?? '' },
    { key: 'total', header: 'Total', align: 'right', nowrap: true, render: (o) => money(o.total.amount, o.total.currency) },
    { key: 'financial', header: 'Estado del pago', nowrap: true, render: (o) => <FinancialBadge status={o.financialStatus} /> },
    {
      key: 'fulfillment',
      header: 'Estado de preparación del pedido',
      nowrap: true,
      render: (o) => (
        <Stack direction="row" spacing={0.5}>
          <FulfillmentBadge status={o.fulfillmentStatus} />
          <ReturnBadge status={o.returnStatus} />
        </Stack>
      ),
    },
    { key: 'items', header: 'Artículos', nowrap: true, render: (o) => itemsLabel(o.itemsCount) },
    { key: 'delivery', header: 'Estado de la entrega', nowrap: true, render: (o) => <DeliveryBadge status={o.deliveryStatus} /> },
    { key: 'method', header: 'Forma de entrega', nowrap: true, render: (o) => (o.deliveryMethod ? (ORDER_DELIVERY_METHOD_LABELS[o.deliveryMethod] ?? o.deliveryMethod) : '') },
    {
      key: 'tags',
      header: 'Etiquetas',
      render: (o) => (
        <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap', maxWidth: 220 }}>
          {o.tags.map((t) => (
            <Chip key={t} size="small" label={t} />
          ))}
        </Stack>
      ),
    },
    { key: 'shop', header: 'Tienda', hidden: !!shopName, nowrap: true, render: (o) => <Chip size="small" variant="outlined" label={o.shop.name} /> },
  ];

  const noneAtAll = page.total === 0 && !searchQuery && tab === 'all' && !page.missingScope.length && !page.failed.length;

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 260px' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <InboxOutlinedIcon sx={{ color: 'text.secondary' }} />
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              Pedidos
            </Typography>
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {shopName ? `Pedidos de la tienda ${shopName}, leídos de Shopify` : 'Pedidos de tus tiendas, leídos de Shopify'}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1}>
          {!noneAtAll && (
            <Button variant="outlined" startIcon={<FileDownloadOutlinedIcon />} href={ordersExportUrl(tenant, { shop: shopHandle, tab, q: searchQuery })} download>
              Exportar
            </Button>
          )}
          {canCreate && (
            <LinkButton variant="contained" startIcon={<AddIcon />} href={`${basePath}/new`}>
              Pedido
            </LinkButton>
          )}
        </Stack>
      </Stack>

      {metrics && <MetricsStrip metrics={metrics.metrics} />}

      {page.missingScope.length > 0 && (
        <Alert severity="warning">
          {page.missingScope.map((s) => s.name).join(', ')}: la app de Shopify aún no tiene permiso para los pedidos. Agrega read_orders, write_orders, write_draft_orders y
          write_merchant_managed_fulfillment_orders en Shopify Dev, publica la versión y pulsa Actualizar en Configuración → Tiendas.
        </Alert>
      )}
      {page.failed.map((f) => (
        <Alert key={f.id} severity="error">
          {f.name}: no se pudieron leer sus pedidos de Shopify ({f.message}). Vuelve a intentarlo en unos minutos.
        </Alert>
      ))}

      {noneAtAll ? (
        <Paper variant="outlined" sx={{ p: 5, textAlign: 'center', borderStyle: 'dashed' }}>
          <InboxOutlinedIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="h2" sx={{ mt: 1 }}>
            Aún no hay pedidos
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Aquí verás los pedidos de tu tienda online y los que crees a mano.
          </Typography>
        </Paper>
      ) : (
        <>
          <TableSearch placeholder="Buscar por número de pedido, cliente, correo o etiqueta" />
          <Tabs
            value={tab}
            onChange={(_, v: OrderTab) => setParams({ tab: v === 'all' ? undefined : v, page: 1 })}
            variant="scrollable"
            allowScrollButtonsMobile
            aria-label="Filtrar pedidos"
            sx={{ minHeight: 40, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minHeight: 40, textTransform: 'none' } }}
          >
            {ORDER_TABS.map((t) => (
              <Tab key={t} value={t} label={ORDER_TAB_LABELS[t]} />
            ))}
          </Tabs>
          <DataTable
            columns={columns}
            data={page}
            getRowId={(o) => o.id}
            searchQuery={searchQuery}
            emptyMessage={tab === 'all' ? 'Aún no hay pedidos.' : 'No hay pedidos en esta pestaña.'}
            aria-label="Pedidos"
          />
        </>
      )}
    </Stack>
  );
}

/** Franja de Shopify: "Hoy" y cada indicador con su línea pequeña por hora. */
function MetricsStrip({ metrics }: { metrics: OrderMetric[] }) {
  const theme = useTheme();
  const value = (m: OrderMetric) => {
    if (m.value === null) return '—';
    if (m.key === 'fulfillTime') return duration(m.value);
    if (m.currency) return money(m.value, m.currency);
    return m.value.toLocaleString('es');
  };
  return (
    <Paper variant="outlined" sx={{ display: 'flex', alignItems: 'stretch', overflowX: 'auto' }} aria-label="Indicadores de hoy" role="region">
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', px: 2, borderRight: 1, borderColor: 'divider', flexShrink: 0 }}>
        <CalendarTodayOutlinedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          Hoy
        </Typography>
      </Stack>
      {metrics.map((m) => (
        <Box key={m.key} sx={{ px: 2, py: 1.25, minWidth: m.key === 'fulfillTime' ? 280 : 190, flex: '1 0 auto' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>
            {ORDER_METRIC_LABELS[m.key]}
          </Typography>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <Typography variant="body2" sx={{ fontWeight: 700 }}>
              {value(m)}
            </Typography>
            <Box sx={{ width: 80, flexShrink: 0 }} aria-hidden>
              <SparkLineChart data={m.points.length ? m.points : [0, 0]} height={24} color={theme.palette.info.main} curve="linear" />
            </Box>
          </Stack>
        </Box>
      ))}
    </Paper>
  );
}
