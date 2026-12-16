// Datos de direcciones de Shopify por país (prefijo telefónico, regiones y sus códigos), generados desde
// github.com/Shopify/worldwide (licencia MIT): son los mismos códigos de región que acepta la Admin API.
import data from './address-regions.json';
import { allCountries } from './countries';

export type Zone = { code: string; name: string };
type RegionInfo = { phone?: string; zones?: Zone[]; zoneLabel?: string; zoneOptional?: boolean; zipLabel?: string };

const regions = data as Record<string, RegionInfo>;

/** Regiones del país (vacío si Shopify no las pide, ej. Alemania o Reino Unido). */
export const countryZones = (country: string): Zone[] => regions[country]?.zones ?? [];

export const zoneLabel = (country: string) => regions[country]?.zoneLabel ?? 'Región';
export const zipLabel = (country: string) => regions[country]?.zipLabel ?? 'Código postal';

/** La región guardada (por código, o por nombre si viene de una dirección antigua). */
export function findZone(country: string, provinceCode: string, province: string): Zone | null {
  const zones = countryZones(country);
  const name = province.trim().toLowerCase();
  return zones.find((z) => z.code === provinceCode) ?? (name ? (zones.find((z) => z.name.toLowerCase() === name) ?? null) : null);
}

export type PhoneCountry = { code: string; label: string; prefix: string };

let phoneCache: PhoneCountry[] | null = null;

/** Países con su prefijo, ordenados por nombre (para el selector del teléfono). */
export function phoneCountries(): PhoneCountry[] {
  phoneCache ??= allCountries().flatMap((c) => {
    const prefix = regions[c.code]?.phone;
    return prefix ? [{ code: c.code, label: c.label, prefix }] : [];
  });
  return phoneCache;
}

const prefixOf = (country: string) => regions[country]?.phone ?? null;

/** Prefijos que comparten varios países: sin otra pista se toma el principal. */
const MAIN_BY_PREFIX: Record<string, string> = {
  '1': 'US', '7': 'RU', '39': 'IT', '44': 'GB', '47': 'NO', '61': 'AU', '64': 'NZ',
  '212': 'MA', '262': 'RE', '358': 'FI', '500': 'FK', '590': 'GP', '599': 'CW',
};

/** Países donde el 0 inicial es parte del número internacional (ej. Italia: +39 06…). */
const KEEPS_LEADING_ZERO = new Set(['IT', 'SM', 'VA']);

/**
 * Separa "+51987654321" en país y número local. Si varios países comparten prefijo (+1 = EE. UU., Canadá…),
 * se prefiere `preferred`.
 */
export function splitPhone(phone: string, preferred: string | null): { country: string; number: string } {
  const fallback = preferred && prefixOf(preferred) ? preferred : '';
  const value = phone.trim();
  if (!value.startsWith('+')) return { country: fallback, number: value };
  const digits = value.slice(1).replace(/\D/g, '');
  const preferredPrefix = fallback ? prefixOf(fallback) : null;
  if (preferredPrefix && digits.startsWith(preferredPrefix)) return { country: fallback, number: digits.slice(preferredPrefix.length) };
  // El prefijo más largo que coincida; si lo comparten varios países, el principal.
  const matches = phoneCountries().filter((c) => digits.startsWith(c.prefix));
  const longest = Math.max(0, ...matches.map((c) => c.prefix.length));
  const best = matches.filter((c) => c.prefix.length === longest);
  const match = best.find((c) => MAIN_BY_PREFIX[c.prefix] === c.code) ?? best[0];
  return match ? { country: match.code, number: digits.slice(match.prefix.length) } : { country: fallback, number: value };
}

/** Une país y número en formato internacional. Un número escrito con "+" se respeta tal cual. */
export function joinPhone(country: string, number: string): string {
  const value = number.trim();
  if (!value) return '';
  if (value.startsWith('+')) return value;
  const prefix = prefixOf(country);
  if (!prefix) return value;
  return `+${prefix}${KEEPS_LEADING_ZERO.has(country) ? value : value.replace(/^0+/, '')}`;
}
