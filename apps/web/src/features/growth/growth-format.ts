// Formatos de Crecimiento: montos, variación contra el periodo anterior y fechas de los ejes.

export function money(amount: number, currency: string | null): string {
  if (!currency) return amount.toLocaleString('es', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return new Intl.NumberFormat('es', { style: 'currency', currency, currencyDisplay: 'symbol' }).format(amount);
}

/** Variación contra el periodo anterior; null si no se puede calcular (antes era 0). */
export function change(current: number, previous: number): number | null {
  if (!previous) return null;
  return (current - previous) / previous;
}

export function percent(value: number): string {
  return new Intl.NumberFormat('es', { style: 'percent', maximumFractionDigits: 1 }).format(value);
}

/** Etiqueta de un punto de la serie: "17 nov" (día) o "13:00" (hora, en la zona de la tienda). */
export function pointLabel(at: string, granularity: 'hour' | 'day', timezone: string | null): string {
  if (granularity === 'hour') {
    return new Intl.DateTimeFormat('es', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: timezone ?? undefined }).format(new Date(at));
  }
  return new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${at.slice(0, 10)}T00:00:00Z`)).replace('.', '');
}

/** "17 nov – 17 dic 2026" a partir del primer y último punto. */
export function periodLabel(first: string | null | undefined, last: string | null | undefined): string {
  if (!first || !last) return '';
  const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`);
  const fmt = (d: string, year: boolean) =>
    new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(day(d)).replace('.', '').replace(' de ', ' ');
  if (first.slice(0, 10) === last.slice(0, 10)) return fmt(first, true);
  return `${fmt(first, false)} – ${fmt(last, true)}`;
}
