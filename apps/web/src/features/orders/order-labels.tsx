import {
  DRAFT_ORDER_STATUS_LABELS,
  ORDER_DELIVERY_STATUS_LABELS,
  ORDER_FINANCIAL_STATUS_LABELS,
  ORDER_FULFILLMENT_STATUS_LABELS,
  ORDER_RETURN_STATUS_LABELS,
} from '@erp/contracts';
import Box from '@mui/material/Box';
import type { Theme } from '@mui/material/styles';

// Estados de un pedido como insignias de Shopify: punto lleno = completo, círculo vacío = pendiente.

type Tone = 'neutral' | 'warning' | 'attention' | 'critical' | 'info' | 'success';

const TONES: Record<Tone, { bg: string; fg: string; darkBg: string; darkFg: string }> = {
  neutral: { bg: '#e3e3e3', fg: '#303030', darkBg: '#3a3a3a', darkFg: '#e3e3e3' },
  warning: { bg: '#ffeb78', fg: '#4f4700', darkBg: '#5c5200', darkFg: '#ffeb78' },
  attention: { bg: '#ffd6a4', fg: '#5e4200', darkBg: '#5e3b00', darkFg: '#ffd6a4' },
  critical: { bg: '#fed1d7', fg: '#8e0b21', darkBg: '#6b0d1c', darkFg: '#fed1d7' },
  info: { bg: '#e0f0ff', fg: '#00527c', darkBg: '#003a5c', darkFg: '#cce7ff' },
  success: { bg: '#cdfee1', fg: '#0c5132', darkBg: '#0c4a2d', darkFg: '#cdfee1' },
};

export function StatusBadge({ label, tone, complete }: { label: string; tone: Tone; complete: boolean }) {
  const t = TONES[tone];
  return (
    <Box
      component="span"
      sx={(theme: Theme) => ({
        display: 'inline-flex',
        alignItems: 'center',
        gap: 0.75,
        px: 1,
        py: 0.25,
        borderRadius: 1.5,
        fontSize: 12.5,
        fontWeight: 500,
        lineHeight: '18px',
        whiteSpace: 'nowrap',
        bgcolor: t.bg,
        color: t.fg,
        ...theme.applyStyles('dark', { bgcolor: t.darkBg, color: t.darkFg }),
      })}
    >
      <Box
        component="span"
        aria-hidden
        sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, border: 1.5, borderColor: 'currentColor', bgcolor: complete ? 'currentColor' : 'transparent' }}
      />
      {label}
    </Box>
  );
}

const FINANCIAL_TONES: Record<string, Tone> = {
  PENDING: 'attention',
  AUTHORIZED: 'attention',
  PARTIALLY_PAID: 'warning',
  PAID: 'neutral',
  PARTIALLY_REFUNDED: 'neutral',
  REFUNDED: 'neutral',
  VOIDED: 'neutral',
  EXPIRED: 'critical',
};

export function FinancialBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const complete = status === 'PAID' || status === 'REFUNDED' || status === 'VOIDED';
  return <StatusBadge label={ORDER_FINANCIAL_STATUS_LABELS[status] ?? status} tone={FINANCIAL_TONES[status] ?? 'neutral'} complete={complete} />;
}

export function FulfillmentBadge({ status }: { status: string }) {
  const done = status === 'FULFILLED' || status === 'RESTOCKED' || status === 'FULFILLMENT_NOT_REQUIRED';
  const tone: Tone = done ? 'neutral' : status === 'ON_HOLD' || status === 'REQUEST_DECLINED' ? 'attention' : status === 'SCHEDULED' ? 'info' : 'warning';
  return <StatusBadge label={ORDER_FULFILLMENT_STATUS_LABELS[status] ?? status} tone={tone} complete={done} />;
}

export function DeliveryBadge({ status }: { status: string | null }) {
  if (!status) return null;
  const tone: Tone = status === 'DELIVERED' || status === 'PICKED_UP' ? 'success' : /FAIL|NOT_DELIVERED|ATTEMPTED|DELAYED|CANCELED/.test(status) ? 'critical' : 'info';
  return <StatusBadge label={ORDER_DELIVERY_STATUS_LABELS[status] ?? status} tone={tone} complete={tone === 'success'} />;
}

export function ReturnBadge({ status }: { status: string }) {
  if (status === 'NO_RETURN') return null;
  return <StatusBadge label={ORDER_RETURN_STATUS_LABELS[status] ?? status} tone={status === 'RETURNED' ? 'neutral' : 'warning'} complete={status === 'RETURNED'} />;
}

/** Borrador: Abierto (amarillo), Factura enviada (azul), Completado (gris, punto lleno). */
export function DraftStatusBadge({ status }: { status: string }) {
  const tone: Tone = status === 'OPEN' ? 'warning' : status === 'INVOICE_SENT' ? 'info' : 'neutral';
  return <StatusBadge label={DRAFT_ORDER_STATUS_LABELS[status] ?? status} tone={tone} complete={status === 'COMPLETED'} />;
}

// ---------- formatos ----------

export function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('es', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "Hoy a las 19:45", "Ayer a las 9:05", "martes a las 18:00" o "3 dic a las 10:00" (como la lista de Shopify). */
export function orderDate(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return `Hoy a las ${time}`;
  if (sameDay(d, yesterday)) return `Ayer a las ${time}`;
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days > 0 && days < 7) return `${d.toLocaleDateString('es', { weekday: 'long' })} a las ${time}`;
  const year = d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' as const };
  return `${d.toLocaleDateString('es', { day: 'numeric', month: 'short', ...year })} a las ${time}`;
}

/** "18 de diciembre de 2026 a las 19:45" */
export function longDate(iso: string): string {
  const d = new Date(iso);
  return `${d.toLocaleDateString('es', { dateStyle: 'long' })} a las ${d.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}`;
}

/** Segundos como "2 h 5 min", "45 min" o "3 d 4 h". */
export function duration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

export const itemsLabel = (n: number) => (n === 1 ? '1 artículo' : `${n} artículos`);
