'use client';

import {
  ORDER_CANCEL_REASON_LABELS,
  ORDER_CANCEL_REASONS,
  ORDER_DELIVERY_METHOD_LABELS,
  ORDER_DELIVERY_STATUS_LABELS,
  type OrderCancelReason,
  type OrderDetail,
  type OrderFulfillment,
  type OrderFulfillmentOrder,
  type OrderLineItem,
} from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import EmailOutlinedIcon from '@mui/icons-material/EmailOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import LocationOnOutlinedIcon from '@mui/icons-material/LocationOnOutlined';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import ReceiptOutlinedIcon from '@mui/icons-material/ReceiptOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import ShoppingCartOutlinedIcon from '@mui/icons-material/ShoppingCartOutlined';
import UnarchiveOutlinedIcon from '@mui/icons-material/UnarchiveOutlined';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';
import Link from '@/components/ui/Link';
import TextLink from '@/components/ui/TextLink';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { archiveOrder, cancelOrder, fulfillOrder, markOrderAsPaid, updateOrder } from '../api/orders.api';
import { FinancialBadge, FulfillmentBadge, itemsLabel, longDate, money, ReturnBadge, StatusBadge } from '../order-labels';

type Props = {
  tenant: string;
  /** /{tenant}/{shop} */
  basePath: string;
  order: OrderDetail;
  canWrite: boolean;
  canFulfill: boolean;
};

type Dialogs = { kind: 'fulfill'; fo: OrderFulfillmentOrder } | { kind: 'note' } | { kind: 'cancel' } | null;

const RISK_LABELS: Record<string, string> = {
  ACCEPT: 'Bajo',
  INVESTIGATE: 'Revisar el pedido',
  CANCEL: 'Alto: Shopify recomienda cancelarlo',
};

/** Pedido, como en Shopify: preparación, pago y cronología a la izquierda; cliente, notas, direcciones y etiquetas a la derecha. */
export default function OrderDetailView({ tenant, basePath, order: initial, canWrite, canFulfill }: Props) {
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  const [order, setOrder] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setOrder(initial);
  }
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);

  const listPath = `${basePath}/orders`;
  const cur = order.payment.currency;
  const lineById = new Map(order.lineItems.map((l) => [l.id, l]));
  const cancelled = order.cancelledAt !== null;

  /** Ejecuta un cambio en Shopify; true si salió bien. */
  const run = async (key: string, fn: () => Promise<OrderDetail>, done?: string): Promise<boolean> => {
    setBusy(key);
    setError(null);
    try {
      setOrder(await fn());
      if (done) notify(done);
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar el cambio en Shopify');
      return false;
    } finally {
      setBusy(null);
    }
  };

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
      {/* ---------- cabecera ---------- */}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', mb: 2, flexWrap: 'wrap', rowGap: 1 }}>
        <IconButton component={Link} href={listPath} aria-label="Volver a pedidos">
          <ArrowBackIcon />
        </IconButton>
        <Box sx={{ flex: '1 1 260px', minWidth: 0 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 0.5 }}>
            <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
              {order.name}
            </Typography>
            {cancelled && <StatusBadge label="Cancelado" tone="neutral" complete />}
            <FinancialBadge status={order.financialStatus} />
            <FulfillmentBadge status={order.fulfillmentStatus} />
            <ReturnBadge status={order.returnStatus} />
            {order.closed && <StatusBadge label="Archivado" tone="neutral" complete />}
            {order.test && <StatusBadge label="Prueba" tone="info" complete={false} />}
          </Stack>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {hydrated ? longDate(order.createdAt) : '…'}
            {order.channel ? ` de ${order.channel}` : ''}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          {order.adminUrl && (
            <Button variant="outlined" size="small" href={order.adminUrl} target="_blank" rel="noopener noreferrer" endIcon={<OpenInNewIcon fontSize="small" />}>
              Ver en Shopify
            </Button>
          )}
          {canWrite && (
            <IconButton size="small" aria-label="Más acciones" onClick={(e) => setMenu(e.currentTarget)} sx={{ border: 1, borderColor: 'divider' }}>
              <MoreHorizIcon fontSize="small" />
            </IconButton>
          )}
          <Stack direction="row" sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
            <NavArrow href={order.newer ? `${listPath}/${order.newer}` : null} label="Pedido más reciente" icon={<KeyboardArrowUpIcon fontSize="small" />} />
            <NavArrow href={order.older ? `${listPath}/${order.older}` : null} label="Pedido anterior" icon={<KeyboardArrowDownIcon fontSize="small" />} />
          </Stack>
        </Stack>
      </Stack>

      <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          disabled={!!busy}
          onClick={() => {
            setMenu(null);
            void run('archive', () => archiveOrder(tenant, order.id, !order.closed), order.closed ? 'Pedido desarchivado' : 'Pedido archivado');
          }}
        >
          <ListItemIcon>
            <UnarchiveOutlinedIcon fontSize="small" />
          </ListItemIcon>
          {order.closed ? 'Desarchivar' : 'Archivar'}
        </MenuItem>
        {!cancelled && (
          <MenuItem
            sx={{ color: 'error.main' }}
            onClick={() => {
              setMenu(null);
              setDialog({ kind: 'cancel' });
            }}
          >
            Cancelar pedido
          </MenuItem>
        )}
      </Menu>

      {error && !dialog && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {cancelled && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Este pedido se canceló{hydrated && order.cancelledAt ? ` el ${longDate(order.cancelledAt)}` : ''}
          {order.cancelReason ? ` (${ORDER_CANCEL_REASON_LABELS[order.cancelReason as OrderCancelReason] ?? order.cancelReason})` : ''}.
        </Alert>
      )}

      <Grid container spacing={2.5}>
        {/* ---------- columna principal ---------- */}
        <Grid size={{ xs: 12, md: 8 }}>
          <Stack spacing={2.5}>
            {order.fulfillmentOrders.map((fo) => (
              <ItemsCard
                key={fo.id}
                icon={<LocalShippingOutlinedIcon fontSize="small" />}
                tone="warning"
                title="No preparado"
                count={fo.lineItems.reduce((a, l) => a + l.remaining, 0)}
                action={
                  canFulfill &&
                  fo.canFulfill &&
                  !cancelled && (
                    <Button variant="contained" size="small" onClick={() => setDialog({ kind: 'fulfill', fo })}>
                      Marcar como preparado
                    </Button>
                  )
                }
                meta={
                  <>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      {fo.deliveryMethod ? (ORDER_DELIVERY_METHOD_LABELS[fo.deliveryMethod] ?? fo.deliveryMethod) : 'Entrega'}
                    </Typography>
                    {fo.location && <Chip size="small" icon={<LocationOnOutlinedIcon />} label={fo.location} />}
                  </>
                }
                lines={fo.lineItems.filter((l) => l.remaining > 0).flatMap((l) => (lineById.get(l.lineItemId) ? [{ line: lineById.get(l.lineItemId)!, quantity: l.remaining }] : []))}
                currency={cur}
              />
            ))}
            {order.fulfillments.map((f) => (
              <FulfilledCard key={f.id} fulfillment={f} lineById={lineById} currency={cur} hydrated={hydrated} />
            ))}
            {order.fulfillmentOrders.length === 0 && order.fulfillments.length === 0 && order.lineItems.length > 0 && (
              <ItemsCard
                icon={<ShoppingCartOutlinedIcon fontSize="small" />}
                tone="neutral"
                title="Artículos"
                count={order.lineItems.reduce((a, l) => a + l.quantity, 0)}
                lines={order.lineItems.map((line) => ({ line, quantity: line.quantity }))}
                currency={cur}
              />
            )}

            <PaymentCard order={order} canWrite={canWrite && !cancelled} busy={busy === 'paid'} onMarkPaid={() => void run('paid', () => markOrderAsPaid(tenant, order.id), 'Pedido marcado como pagado')} />

            <Box>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1.5 }}>
                Cronología
              </Typography>
              <Timeline events={order.events} hydrated={hydrated} />
            </Box>
          </Stack>
        </Grid>

        {/* ---------- columna lateral ---------- */}
        <Grid size={{ xs: 12, md: 4 }}>
          <Paper variant="outlined">
            <SideBlock title="Cliente">
              {order.customer ? (
                <Stack spacing={0.75}>
                  {order.customer.erpId ? (
                    <TextLink href={`${basePath}/customers/${order.customer.erpId}`} variant="body2" sx={{ fontWeight: 600 }}>
                      {order.customer.name}
                    </TextLink>
                  ) : (
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {order.customer.name}
                    </Typography>
                  )}
                  <IconText icon={<ShoppingCartOutlinedIcon fontSize="small" />}>{order.customer.ordersCount === 1 ? '1 pedido' : `${order.customer.ordersCount} pedidos`}</IconText>
                  {(order.email ?? order.customer.email) && <IconText icon={<EmailOutlinedIcon fontSize="small" />}>{order.email ?? order.customer.email}</IconText>}
                  {(order.phone ?? order.customer.phone) && <IconText icon={<PhoneOutlinedIcon fontSize="small" />}>{order.phone ?? order.customer.phone}</IconText>}
                </Stack>
              ) : (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  Sin cliente
                </Typography>
              )}
            </SideBlock>
            <SideBlock
              title="Notas"
              action={
                canWrite && (
                  <Tooltip title={order.note ? 'Editar nota' : 'Agregar nota'}>
                    <IconButton size="small" aria-label={order.note ? 'Editar nota' : 'Agregar nota'} onClick={() => setDialog({ kind: 'note' })}>
                      {order.note ? <EditOutlinedIcon fontSize="small" /> : <AddIcon fontSize="small" />}
                    </IconButton>
                  </Tooltip>
                )
              }
            >
              <Typography variant="body2" sx={{ color: order.note ? 'text.primary' : 'text.secondary', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {order.note || 'No hay notas'}
              </Typography>
            </SideBlock>
            <SideBlock title="Dirección de envío">
              <AddressLines lines={order.shippingAddress} empty="Sin dirección de envío" />
            </SideBlock>
            <SideBlock title="Dirección de facturación">
              {order.billingAddress && order.shippingAddress && order.billingAddress.join('\n') === order.shippingAddress.join('\n') ? (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  Igual que la dirección de envío
                </Typography>
              ) : (
                <AddressLines lines={order.billingAddress} empty="Sin dirección de facturación" />
              )}
            </SideBlock>
            <SideBlock title="Información del canal">
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                Canal
              </Typography>
              <Typography variant="body2">{order.channel ?? 'Desconocido'}</Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
                Tienda
              </Typography>
              <Typography variant="body2">{order.shop.name}</Typography>
            </SideBlock>
            <SideBlock title="Análisis de fraude">
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <IconText icon={<ShieldOutlinedIcon fontSize="small" />}>Riesgo de fraude</IconText>
                <Typography variant="body2" sx={{ color: order.risk === 'CANCEL' ? 'error.main' : 'text.secondary', textAlign: 'right' }}>
                  {(order.risk && RISK_LABELS[order.risk]) ?? 'No disponible'}
                </Typography>
              </Stack>
            </SideBlock>
            <SideBlock title="Etiquetas" last>
              <Autocomplete
                multiple
                freeSolo
                options={[]}
                value={order.tags}
                onChange={(_, next) => {
                  const tags = [...new Set(next.map((t) => t.trim()).filter(Boolean))];
                  void run('tags', () => updateOrder(tenant, order.id, { tags }));
                }}
                disabled={!canWrite || !!busy}
                size="small"
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder={order.tags.length ? '' : 'Agregar etiquetas'}
                    helperText={canWrite ? 'Escribe y presiona Enter' : undefined}
                    slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Etiquetas del pedido' } }}
                  />
                )}
              />
            </SideBlock>
          </Paper>
        </Grid>
      </Grid>

      {dialog?.kind === 'fulfill' && (
        <FulfillDialog
          fo={dialog.fo}
          lineById={lineById}
          busy={busy === 'fulfill'}
          error={error}
          hasEmail={!!(order.email ?? order.customer?.email)}
          onCancel={() => {
            setDialog(null);
            setError(null);
          }}
          onConfirm={async (input) => {
            if (await run('fulfill', () => fulfillOrder(tenant, order.id, { fulfillmentOrderId: dialog.fo.id, ...input }), 'Artículos marcados como preparados')) setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'note' && (
        <NoteDialog
          note={order.note ?? ''}
          busy={busy === 'note'}
          error={error}
          onCancel={() => {
            setDialog(null);
            setError(null);
          }}
          onSave={async (note) => {
            if (await run('note', () => updateOrder(tenant, order.id, { note: note.trim() ? note : null }), 'Nota guardada')) setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'cancel' && (
        <CancelDialog
          order={order}
          busy={busy === 'cancel'}
          error={error}
          onCancel={() => {
            setDialog(null);
            setError(null);
          }}
          onConfirm={async (input) => {
            if (await run('cancel', () => cancelOrder(tenant, order.id, input), 'Pedido cancelado')) setDialog(null);
          }}
        />
      )}
    </Box>
  );
}

// ---------- piezas ----------

function NavArrow({ href, label, icon }: { href: string | null; label: string; icon: ReactNode }) {
  return (
    <Tooltip title={href ? label : ''}>
      <span>
        {href ? (
          <IconButton size="small" component={Link} href={href} aria-label={label}>
            {icon}
          </IconButton>
        ) : (
          <IconButton size="small" disabled aria-label={label}>
            {icon}
          </IconButton>
        )}
      </span>
    </Tooltip>
  );
}

function SideBlock({ title, action, last, children }: { title: string; action?: ReactNode; last?: boolean; children: ReactNode }) {
  return (
    <Box sx={{ p: 2, ...(last ? {} : { borderBottom: 1, borderColor: 'divider' }) }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1, minHeight: 28 }}>
        <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Box>
  );
}

function IconText({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.secondary', minWidth: 0 }}>
      {icon}
      <Typography variant="body2" sx={{ color: 'text.primary', overflowWrap: 'anywhere' }}>
        {children}
      </Typography>
    </Stack>
  );
}

function AddressLines({ lines, empty }: { lines: string[] | null; empty: string }) {
  if (!lines) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {empty}
      </Typography>
    );
  }
  return (
    <Box>
      {lines.map((l, i) => (
        <Typography key={i} variant="body2">
          {l}
        </Typography>
      ))}
    </Box>
  );
}

function LineThumb({ src }: { src: string | null }) {
  return (
    <Box
      sx={{
        width: 40,
        height: 40,
        flexShrink: 0,
        borderRadius: 1,
        border: 1,
        borderColor: 'divider',
        overflow: 'hidden',
        display: 'grid',
        placeItems: 'center',
        bgcolor: 'background.paper',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- miniatura del CDN de Shopify */}
      {src ? <img src={src} alt="" width={40} height={40} style={{ objectFit: 'cover' }} /> : <ImageOutlinedIcon fontSize="small" sx={{ color: 'text.disabled' }} />}
    </Box>
  );
}

function LineRow({ line, quantity, currency }: { line: OrderLineItem; quantity: number; currency: string }) {
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 1 }}>
      <LineThumb src={line.image} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {line.title}
        </Typography>
        <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap', mt: 0.25 }}>
          {line.variantTitle && <Chip size="small" label={line.variantTitle} />}
          {line.sku && (
            <Typography variant="caption" sx={{ color: 'text.secondary', alignSelf: 'center' }}>
              SKU: {line.sku}
            </Typography>
          )}
        </Stack>
      </Box>
      <Typography variant="body2" sx={{ whiteSpace: 'nowrap', color: 'text.secondary' }}>
        {line.originalUnitPrice !== line.unitPrice && (
          <Box component="s" sx={{ mr: 0.5 }}>
            {money(line.originalUnitPrice, currency)}
          </Box>
        )}
        {money(line.unitPrice, currency)} × {quantity}
      </Typography>
      <Typography variant="body2" sx={{ whiteSpace: 'nowrap', minWidth: 80, textAlign: 'right' }}>
        {money(line.unitPrice * quantity, currency)}
      </Typography>
    </Stack>
  );
}

function CardTitle({ icon, tone, title, count, action }: { icon: ReactNode; tone: 'warning' | 'neutral' | 'success'; title: string; count?: number; action?: ReactNode }) {
  const colors = { warning: ['#ffeb78', '#4f4700'], neutral: ['action.selected', 'text.primary'], success: ['#cdfee1', '#0c5132'] }[tone];
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', mb: 1.25, flexWrap: 'wrap', rowGap: 1 }}>
      <Box sx={{ width: 28, height: 28, borderRadius: 1, display: 'grid', placeItems: 'center', bgcolor: colors[0], color: colors[1] }}>{icon}</Box>
      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, flex: 1 }}>
        {title}
        {count !== undefined && (
          <Typography component="span" variant="body2" sx={{ color: 'text.secondary', ml: 1 }}>
            {itemsLabel(count)}
          </Typography>
        )}
      </Typography>
      {action}
    </Stack>
  );
}

function ItemsCard(props: {
  icon: ReactNode;
  tone: 'warning' | 'neutral';
  title: string;
  count: number;
  action?: ReactNode;
  meta?: ReactNode;
  lines: { line: OrderLineItem; quantity: number }[];
  currency: string;
}) {
  return (
    <Box>
      <CardTitle icon={props.icon} tone={props.tone} title={props.title} count={props.count} action={props.action} />
      <Paper variant="outlined" sx={{ px: 2, py: 1 }}>
        {props.meta && (
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', py: 1, borderBottom: 1, borderColor: 'divider' }}>
            {props.meta}
          </Stack>
        )}
        {props.lines.map(({ line, quantity }) => (
          <LineRow key={line.id} line={line} quantity={quantity} currency={props.currency} />
        ))}
      </Paper>
    </Box>
  );
}

function FulfilledCard({ fulfillment: f, lineById, currency, hydrated }: { fulfillment: OrderFulfillment; lineById: Map<string, OrderLineItem>; currency: string; hydrated: boolean }) {
  const count = f.lineItems.reduce((a, l) => a + l.quantity, 0);
  return (
    <Box>
      <CardTitle icon={<CheckCircleOutlineIcon fontSize="small" />} tone="success" title="Preparado" count={count} />
      <Paper variant="outlined" sx={{ px: 2, py: 1 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', py: 1, borderBottom: 1, borderColor: 'divider', flexWrap: 'wrap', rowGap: 0.5 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {f.name}
            {hydrated ? ` · ${longDate(f.createdAt)}` : ''}
            {f.displayStatus ? ` · ${ORDER_DELIVERY_STATUS_LABELS[f.displayStatus] ?? f.displayStatus}` : ''}
          </Typography>
          {f.location && <Chip size="small" icon={<LocationOnOutlinedIcon />} label={f.location} />}
        </Stack>
        {f.tracking.map((t, i) => (
          <Typography key={i} variant="body2" sx={{ py: 0.75 }}>
            {t.company ? `${t.company}: ` : 'Seguimiento: '}
            {t.url ? (
              <TextLink href={t.url} target="_blank" rel="noopener noreferrer">
                {t.number ?? t.url}
              </TextLink>
            ) : (
              (t.number ?? '')
            )}
          </Typography>
        ))}
        {f.lineItems.flatMap((l) => {
          const line = lineById.get(l.lineItemId);
          return line ? [<LineRow key={l.lineItemId} line={line} quantity={l.quantity} currency={currency} />] : [];
        })}
      </Paper>
    </Box>
  );
}

function Row({ label, detail, value, bold }: { label: string; detail?: string; value: string; bold?: boolean }) {
  return (
    <Stack direction="row" spacing={2} sx={{ py: 0.5 }}>
      <Typography variant="body2" sx={{ width: 140, flexShrink: 0, fontWeight: bold ? 600 : 400 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ flex: 1, color: 'text.secondary', minWidth: 0 }}>
        {detail}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: bold ? 600 : 400, whiteSpace: 'nowrap' }}>
        {value}
      </Typography>
    </Stack>
  );
}

function PaymentCard({ order, canWrite, busy, onMarkPaid }: { order: OrderDetail; canWrite: boolean; busy: boolean; onMarkPaid: () => void }) {
  const p = order.payment;
  const m = (n: number) => money(n, p.currency);
  const paid = order.financialStatus === 'PAID' || order.financialStatus === 'PARTIALLY_REFUNDED' || order.financialStatus === 'REFUNDED';
  return (
    <Box>
      <CardTitle icon={<ReceiptOutlinedIcon fontSize="small" />} tone={paid ? 'neutral' : 'warning'} title={paid ? 'Pagado' : (order.financialStatus === 'PENDING' ? 'Pago pendiente' : 'Pago')} />
      <Paper variant="outlined" sx={{ px: 2, py: 1.5 }}>
        <Row label="Subtotal" detail={itemsLabel(p.itemsCount)} value={m(p.subtotal)} />
        {p.discounts > 0 && <Row label="Descuento" detail={p.discountCodes.join(', ')} value={`-${m(p.discounts)}`} />}
        {(p.shipping > 0 || p.shippingTitle) && <Row label="Envío" detail={p.shippingTitle ?? undefined} value={m(p.shipping)} />}
        {p.taxes > 0 && <Row label="Impuestos" value={m(p.taxes)} />}
        <Row label="Total" value={m(p.total)} bold />
        <Divider sx={{ my: 1 }} />
        <Row label="Pagado" detail={p.gateways.map((g) => (g === 'manual' ? 'Manual' : g)).join(', ')} value={m(p.paid)} />
        {p.refunded > 0 && <Row label="Reembolsado" value={`-${m(p.refunded)}`} />}
        {p.outstanding > 0 && <Row label="Saldo pendiente" value={m(p.outstanding)} bold />}
        {canWrite && order.canMarkAsPaid && (
          <Stack direction="row" sx={{ justifyContent: 'flex-end', mt: 1.5, pt: 1.5, borderTop: 1, borderColor: 'divider' }}>
            <Button variant="contained" size="small" onClick={onMarkPaid} loading={busy}>
              Marcar como pagado
            </Button>
          </Stack>
        )}
      </Paper>
    </Box>
  );
}

function Timeline({ events, hydrated }: { events: OrderDetail['events']; hydrated: boolean }) {
  if (!events.length) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Todavía no hay actividad.
      </Typography>
    );
  }
  // Fechas y horas en la zona del navegador: solo ya hidratado.
  if (!hydrated) return null;
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const dayLabel = (d: Date) =>
    d.toDateString() === now.toDateString()
      ? 'Hoy'
      : d.toDateString() === yesterday.toDateString()
        ? 'Ayer'
        : d.toLocaleDateString('es', { day: 'numeric', month: 'long', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  const ago = (d: Date) => {
    const mins = Math.round((now.getTime() - d.getTime()) / 60_000);
    if (mins < 1) return 'Ahora';
    if (mins < 60) return rtf.format(-mins, 'minute');
    if (mins < 24 * 60) return rtf.format(-Math.round(mins / 60), 'hour');
    return d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
  };
  const groups: { day: string; items: OrderDetail['events'] }[] = [];
  for (const e of events) {
    const day = dayLabel(new Date(e.at));
    const last = groups.at(-1);
    if (last?.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }
  return (
    <Box sx={{ position: 'relative', pl: 3 }}>
      <Box sx={{ position: 'absolute', left: 7, top: 4, bottom: 4, width: 2, bgcolor: 'divider', borderRadius: 1 }} />
      <Stack spacing={2}>
        {groups.map((g) => (
          <Box key={g.day}>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
              {g.day}
            </Typography>
            <Stack spacing={1.25}>
              {g.items.map((e) => (
                <Stack key={e.id} direction="row" spacing={1.5} sx={{ alignItems: 'baseline', position: 'relative' }}>
                  <Box
                    sx={{ position: 'absolute', left: -21, top: 6, width: 10, height: 10, borderRadius: '50%', bgcolor: 'text.primary', border: 2, borderColor: 'background.default' }}
                  />
                  <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    {e.text}
                  </Typography>
                  <Tooltip title={longDate(e.at)}>
                    <Typography variant="caption" sx={{ color: 'text.secondary', flexShrink: 0, whiteSpace: 'nowrap' }}>
                      {ago(new Date(e.at))}
                    </Typography>
                  </Tooltip>
                </Stack>
              ))}
            </Stack>
          </Box>
        ))}
      </Stack>
    </Box>
  );
}

// ---------- diálogos ----------

function FulfillDialog(props: {
  fo: OrderFulfillmentOrder;
  lineById: Map<string, OrderLineItem>;
  busy: boolean;
  error: string | null;
  hasEmail: boolean;
  onCancel: () => void;
  onConfirm: (input: { notifyCustomer: boolean; tracking: { company?: string; number?: string; url?: string } | null }) => void;
}) {
  const [company, setCompany] = useState('');
  const [number, setNumber] = useState('');
  const [url, setUrl] = useState('');
  const [notifyCustomer, setNotify] = useState(props.hasEmail);
  const urlInvalid = !!url && !/^https?:\/\/\S+\.\S+/.test(url.trim());
  const count = props.fo.lineItems.reduce((a, l) => a + l.remaining, 0);
  return (
    <Dialog open onClose={props.busy ? undefined : props.onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>Marcar como preparado</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            Se marcarán como preparados {itemsLabel(count)}
            {props.fo.location ? ` de ${props.fo.location}` : ''}. Si ya los enviaste, agrega el seguimiento.
          </Typography>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField label="Transportista" value={company} onChange={(e) => setCompany(e.target.value)} fullWidth slotProps={{ htmlInput: { maxLength: 100 } }} />
            <TextField label="Número de seguimiento" value={number} onChange={(e) => setNumber(e.target.value)} fullWidth slotProps={{ htmlInput: { maxLength: 100 } }} />
          </Stack>
          <TextField
            label="Enlace de seguimiento"
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            error={urlInvalid}
            helperText={urlInvalid ? 'Escribe un enlace que empiece con https://' : undefined}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
          <FormControlLabel
            control={<Checkbox checked={notifyCustomer} onChange={(e) => setNotify(e.target.checked)} disabled={!props.hasEmail} />}
            label={props.hasEmail ? 'Enviar una notificación al cliente' : 'El pedido no tiene correo para avisar al cliente'}
          />
          {props.error && <Alert severity="error">{props.error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onCancel} disabled={props.busy}>
          Cancelar
        </Button>
        <Button
          variant="contained"
          loading={props.busy}
          disabled={urlInvalid}
          onClick={() => {
            const tracking = { company: company.trim() || undefined, number: number.trim() || undefined, url: url.trim() || undefined };
            props.onConfirm({ notifyCustomer, tracking: tracking.company || tracking.number || tracking.url ? tracking : null });
          }}
        >
          Marcar como preparado
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function NoteDialog({ note, busy, error, onCancel, onSave }: { note: string; busy: boolean; error: string | null; onCancel: () => void; onSave: (note: string) => void }) {
  const [value, setValue] = useState(note);
  return (
    <Dialog open onClose={busy ? undefined : onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>{note ? 'Editar nota' : 'Agregar nota'}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField
            label="Nota"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            multiline
            minRows={3}
            autoFocus
            helperText="La ve tu equipo en Shopify y en el ERP; el cliente no la ve."
            slotProps={{ htmlInput: { maxLength: 5000 } }}
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        <Button variant="contained" loading={busy} disabled={value === note} onClick={() => onSave(value)}>
          Guardar
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function CancelDialog(props: {
  order: OrderDetail;
  busy: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (input: { reason: OrderCancelReason; refund: boolean; restock: boolean; notifyCustomer: boolean; staffNote?: string }) => void;
}) {
  const paid = props.order.payment.paid - props.order.payment.refunded;
  const [reason, setReason] = useState<OrderCancelReason>('CUSTOMER');
  const [refund, setRefund] = useState(paid > 0);
  const [restock, setRestock] = useState(true);
  const [notifyCustomer, setNotify] = useState(!!(props.order.email ?? props.order.customer?.email));
  const [staffNote, setStaffNote] = useState('');
  return (
    <Dialog open onClose={props.busy ? undefined : props.onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>¿Cancelar el pedido {props.order.name}?</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField select label="Motivo de la cancelación" value={reason} onChange={(e) => setReason(e.target.value as OrderCancelReason)}>
            {ORDER_CANCEL_REASONS.map((r) => (
              <MenuItem key={r} value={r}>
                {ORDER_CANCEL_REASON_LABELS[r]}
              </MenuItem>
            ))}
          </TextField>
          <Stack>
            {paid > 0 && (
              <FormControlLabel
                control={<Checkbox checked={refund} onChange={(e) => setRefund(e.target.checked)} />}
                label={`Reembolsar ${money(paid, props.order.payment.currency)} al método de pago original`}
              />
            )}
            <FormControlLabel control={<Checkbox checked={restock} onChange={(e) => setRestock(e.target.checked)} />} label="Reabastecer los artículos en el inventario" />
            <FormControlLabel control={<Checkbox checked={notifyCustomer} onChange={(e) => setNotify(e.target.checked)} />} label="Enviar una notificación al cliente" />
          </Stack>
          <TextField label="Nota para el equipo (opcional)" value={staffNote} onChange={(e) => setStaffNote(e.target.value)} slotProps={{ htmlInput: { maxLength: 255 } }} />
          <Alert severity="warning">Se cancelará en Shopify. Esta acción no se puede deshacer.</Alert>
          {props.error && <Alert severity="error">{props.error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onCancel} disabled={props.busy}>
          Volver
        </Button>
        <Button
          variant="contained"
          color="error"
          loading={props.busy}
          onClick={() => props.onConfirm({ reason, refund: paid > 0 && refund, restock, notifyCustomer, staffNote: staffNote.trim() || undefined })}
        >
          Cancelar pedido
        </Button>
      </DialogActions>
    </Dialog>
  );
}
