import type { SegmentCreator, SegmentListItem } from '@erp/contracts';
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined';
import ShoppingBagIcon from '@mui/icons-material/ShoppingBag';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

/** "100 %", "12,5 %". */
export const percentText = (percent: number) => `${percent.toLocaleString('es', { maximumFractionDigits: 1 })} %`;

/** "Se creó el 27 nov 2026" / "Se editó el 3 dic 2026" (fecha local: usar ya hidratado). */
export function activityText(s: Pick<SegmentListItem, 'lastActivity' | 'lastActivityAt'>): string {
  const date = new Date(s.lastActivityAt)
    .toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })
    .replace('.', '');
  return `${s.lastActivity === 'EDITED' ? 'Se editó' : 'Se creó'} el ${date}`;
}

/** Shopify (vino de la tienda) o la persona que lo creó en el ERP. */
export function CreatedBy({ creator }: { creator: SegmentCreator }) {
  const shopify = creator.kind === 'SHOPIFY';
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      {shopify ? <ShoppingBagIcon fontSize="small" sx={{ color: '#5e8e3e' }} /> : <PersonOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
      <Typography variant="body2" component="span">
        {shopify ? 'Shopify' : (creator.name ?? 'Persona eliminada')}
      </Typography>
    </Stack>
  );
}
