import type { CompanyAddress } from '@erp/contracts';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import { countryName } from '@/lib/countries';

/** "0,00 $" como en Shopify (con la moneda de la empresa; sin moneda, solo el número). */
export function moneyText(amount: string, currency: string | null): string {
  const n = Number(amount) || 0;
  if (!currency) return n.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  try {
    return n.toLocaleString('es', { style: 'currency', currency });
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

export const ordersText = (n: number) => `${n.toLocaleString('es')} ${n === 1 ? 'pedido' : 'pedidos'}`;
export const locationsText = (n: number) => `${n} ${n === 1 ? 'sucursal' : 'sucursales'}`;

/** "Aprobado" (algún cliente puede hacer pedidos) o "No aprobado", como la columna Pedidos de Shopify. */
export function ApprovalChip({ approved }: { approved: boolean }) {
  return approved ? (
    <Chip
      size="small"
      color="success"
      label={
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
          <Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'currentColor' }} />
          Aprobado
        </Box>
      }
    />
  ) : (
    <Chip size="small" label="No aprobado" />
  );
}

/** Dirección en líneas, como la muestra Shopify. */
export function companyAddressLines(a: CompanyAddress): string[] {
  return [
    a.recipient,
    [a.firstName, a.lastName].filter(Boolean).join(' '),
    [a.address1, a.address2].filter(Boolean).join(', '),
    [a.zip, a.city, a.province || a.zoneCode].filter(Boolean).join(' '),
    countryName(a.countryCode),
    a.phone,
  ].filter((line): line is string => !!line);
}

/** "Hace más de 4 años" (Cliente desde...). */
export function sinceText(iso: string, now: number): string {
  const days = Math.max(0, Math.floor((now - Date.parse(iso)) / 86_400_000));
  if (days < 1) return 'hoy';
  if (days < 30) return `hace ${days} ${days === 1 ? 'día' : 'días'}`;
  const months = Math.floor(days / 30);
  if (months < 12) return `hace ${months} ${months === 1 ? 'mes' : 'meses'}`;
  const years = Math.floor(days / 365);
  return `hace más de ${years} ${years === 1 ? 'año' : 'años'}`;
}
