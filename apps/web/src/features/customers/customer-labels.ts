import type { CustomerAddressInput, EmailMarketingState, SmsMarketingState } from '@erp/contracts';
import { countryName } from '@/lib/countries';

type Label = { label: string; color: 'success' | 'default' | 'warning' | 'error' };

/** Suscripción por email, como en la lista de Shopify. */
export const EMAIL_MARKETING_LABELS: Record<EmailMarketingState, Label> = {
  SUBSCRIBED: { label: 'Suscrito', color: 'success' },
  NOT_SUBSCRIBED: { label: 'No suscrito', color: 'default' },
  PENDING: { label: 'Pendiente', color: 'warning' },
  UNSUBSCRIBED: { label: 'Se dio de baja', color: 'default' },
  REDACTED: { label: 'Datos borrados', color: 'default' },
  INVALID: { label: 'Email no válido', color: 'error' },
};

export const SMS_MARKETING_LABELS: Record<SmsMarketingState, Label> = {
  SUBSCRIBED: { label: 'Suscrito', color: 'success' },
  NOT_SUBSCRIBED: { label: 'No suscrito', color: 'default' },
  PENDING: { label: 'Pendiente', color: 'warning' },
  UNSUBSCRIBED: { label: 'Se dio de baja', color: 'default' },
  REDACTED: { label: 'Datos borrados', color: 'default' },
};

/** "Ottawa, Canadá" (ciudad y país; la región si no hay ciudad). */
export function locationText(a: { city?: string | null; province?: string | null; countryCode?: string | null }): string {
  return [a.city || a.province, countryName(a.countryCode)].filter(Boolean).join(', ');
}

/** Dirección en líneas, como la muestra Shopify. */
export function addressLines(a: CustomerAddressInput): string[] {
  const name = [a.firstName, a.lastName].filter(Boolean).join(' ');
  return [
    name,
    a.company,
    [a.address1, a.address2].filter(Boolean).join(', '),
    [a.zip, a.city, a.province || a.provinceCode].filter(Boolean).join(' '),
    countryName(a.countryCode),
    a.phone,
  ].filter((line): line is string => !!line);
}

/** "S/ 120.50"-like: moneda y monto. */
export const moneyText = (amount: string, currency: string) => `${currency} ${amount}`;
