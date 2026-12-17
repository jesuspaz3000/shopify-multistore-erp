import {
  type DiscountCombines,
  type DiscountEligibilityKind,
  type DiscountStatus,
  type DiscountType,
  DISCOUNT_STATUS_LABELS,
  DISCOUNT_TYPE_LABELS,
} from '@erp/contracts';
import AppsOutlinedIcon from '@mui/icons-material/AppsOutlined';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import type { SvgIconProps } from '@mui/material/SvgIcon';

/** Icono de cada tipo, como en Shopify: etiqueta (productos), bandeja (pedido), camión (envío). */
export function DiscountTypeIcon({ type, ...props }: { type: DiscountType } & SvgIconProps) {
  const Icon = type === 'ORDER' ? InboxOutlinedIcon : type === 'SHIPPING' ? LocalShippingOutlinedIcon : type === 'APP' ? AppsOutlinedIcon : LocalOfferOutlinedIcon;
  return <Icon fontSize="small" {...props} />;
}

/** Nombre del tipo en el listado ("Monto de descuento en el producto"). */
export const typeListLabel = (type: DiscountType) => (type === 'PRODUCT' ? 'Monto de descuento en el producto' : DISCOUNT_TYPE_LABELS[type].label);

const STATUS_COLOR: Record<DiscountStatus, 'success' | 'warning' | 'default'> = { ACTIVE: 'success', SCHEDULED: 'warning', EXPIRED: 'default' };

export function DiscountStatusChip({ status }: { status: DiscountStatus }) {
  return <Chip size="small" color={STATUS_COLOR[status]} variant={status === 'EXPIRED' ? 'outlined' : 'filled'} label={DISCOUNT_STATUS_LABELS[status]} sx={{ fontWeight: 500 }} />;
}

export const ELIGIBILITY_LABELS: Record<DiscountEligibilityKind, string> = {
  ALL: 'Todos los clientes',
  SEGMENTS: 'Segmentos de clientes específicos',
  CUSTOMERS: 'Clientes específicos',
  OTHER: 'Mercados u otra condición',
};

/** Con qué otros descuentos se combina: los tres iconos, resaltados los que sí. */
export function CombinesIcons({ value }: { value: DiscountCombines }) {
  const items: { on: boolean; type: DiscountType; label: string }[] = [
    { on: value.product, type: 'PRODUCT', label: 'descuentos de producto' },
    { on: value.order, type: 'ORDER', label: 'descuentos de pedido' },
    { on: value.shipping, type: 'SHIPPING', label: 'descuentos de envío' },
  ];
  const yes = items.filter((i) => i.on).map((i) => i.label);
  const title = yes.length ? `Se combina con ${yes.join(', ')}` : 'No se combina con otros descuentos';
  return (
    <Tooltip title={title}>
      <Stack direction="row" spacing={0.75} aria-label={title} role="img">
        {items.map((i) => (
          <Box key={i.type} sx={{ display: 'flex', color: i.on ? 'text.primary' : 'text.disabled' }}>
            <DiscountTypeIcon type={i.type} sx={{ fontSize: 18 }} />
          </Box>
        ))}
      </Stack>
    </Tooltip>
  );
}

/** Texto de combinaciones para el resumen y la tarjeta "Combinaciones". */
export function combinesText(value: DiscountCombines, name = 'Este descuento'): string {
  const yes = [value.product && 'de producto', value.order && 'de pedido', value.shipping && 'de envío'].filter(Boolean) as string[];
  if (!yes.length) return `${name} no se combinará con otros descuentos de producto, de pedido o de envío en el carrito del cliente.`;
  const list = yes.length === 1 ? yes[0] : `${yes.slice(0, -1).join(', ')} y ${yes.at(-1)}`;
  return `${name} se puede combinar con descuentos ${list}.`;
}
