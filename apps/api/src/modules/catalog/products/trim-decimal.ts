/** numeric(18,4) llega como "19.9000": se muestra "19.90" (o "20" si es entero). */
export function trimDecimal(value: string): string {
  const [int, frac = ''] = value.split('.');
  const trimmed = frac.replace(/0+$/, '');
  if (!trimmed) return int;
  return `${int}.${trimmed.length === 1 ? `${trimmed}0` : trimmed}`;
}
