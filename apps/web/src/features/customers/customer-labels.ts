import type { CustomerAddressInput, CustomerState, EmailMarketingState, SmsMarketingState } from '@erp/contracts';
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

/** Cuenta del cliente en la tienda Shopify. */
export const ACCOUNT_LABELS: Record<CustomerState, string> = {
  ENABLED: 'Tiene cuenta en la tienda',
  INVITED: 'Invitado a crear su cuenta',
  DECLINED: 'Rechazó la invitación a crear su cuenta',
  DISABLED: 'No ha iniciado sesión',
};

/** Idiomas para las notificaciones (lista fija: Intl daría nombres distintos en el servidor y el navegador). */
export const LANGUAGES: { code: string; label: string }[] = [
  { code: 'es', label: 'Español' },
  { code: 'en', label: 'Inglés' },
  { code: 'pt-BR', label: 'Portugués (Brasil)' },
  { code: 'pt-PT', label: 'Portugués (Portugal)' },
  { code: 'fr', label: 'Francés' },
  { code: 'de', label: 'Alemán' },
  { code: 'it', label: 'Italiano' },
  { code: 'nl', label: 'Neerlandés' },
  { code: 'ja', label: 'Japonés' },
  { code: 'zh-CN', label: 'Chino simplificado' },
];

/** "Inglés" para "en" o "en-US"; el código tal cual si no está en la lista. */
export function languageName(locale: string): string {
  const exact = LANGUAGES.find((l) => l.code.toLowerCase() === locale.toLowerCase());
  const base = LANGUAGES.find((l) => l.code === locale.split('-')[0].toLowerCase());
  return (exact ?? base)?.label ?? locale;
}

/** "Hoy", "19 días", "3 meses", "2 años": cuánto hace (como "Cliente desde" en Shopify). */
export function timeAgo(iso: string, now: number): string {
  const days = Math.floor((now - new Date(iso).getTime()) / 86_400_000);
  if (days < 1) return 'Hoy';
  if (days < 60) return days === 1 ? '1 día' : `${days} días`;
  const months = Math.floor(days / 30.44);
  if (months < 24) return `${months} meses`;
  return `${Math.floor(days / 365.25)} años`;
}

/** Roles de Shopify B2B que vienen en inglés (los creados por la tienda se muestran tal cual). */
const ROLE_LABELS: Record<string, string> = {
  'Ordering only': 'Solo realizar pedidos',
  'Location admin': 'Administrador de ubicación',
};

export const roleLabel = (name: string) => ROLE_LABELS[name] ?? name;
