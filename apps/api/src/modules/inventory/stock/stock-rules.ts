import type { StockSyncMode } from '@erp/contracts';

// Cuánto stock publica una tienda Shopify según el disponible REAL del ERP en la bodega que la abastece.

export type StockRule = { mode: StockSyncMode; percentage: number | null; buffer: number | null };

/**
 * - MIRROR: lo mismo que el ERP.
 * - PERCENTAGE: un porcentaje (redondeado hacia abajo: nunca se publica más de lo que hay).
 * - BUFFER: el disponible menos un colchón de seguridad (mínimo 0).
 * - MANUAL / NONE: el ERP no publica (se maneja a mano en Shopify) -> null.
 */
export function publishedQuantity(rule: StockRule, available: number): number | null {
  const real = Math.max(0, available);
  switch (rule.mode) {
    case 'MIRROR':
      return real;
    case 'PERCENTAGE':
      return Math.floor((real * Math.min(100, Math.max(0, rule.percentage ?? 100))) / 100);
    case 'BUFFER':
      return Math.max(0, real - Math.max(0, rule.buffer ?? 0));
    default:
      return null;
  }
}

/**
 * Diferencia a enviar a Shopify cuando el ERP pasa de `before` a `after` en la bodega. Se envía la
 * diferencia (no el total) para no borrar ventas que Shopify haya hecho mientras tanto. null = no se publica.
 */
export function publishedDelta(rule: StockRule, before: number, after: number): number | null {
  const from = publishedQuantity(rule, before);
  const to = publishedQuantity(rule, after);
  return from === null || to === null ? null : to - from;
}

/** Motivo de Shopify para un motivo del ERP ("initial" no existe en Shopify: es una corrección). */
export function shopifyReason(reason: string): string {
  return reason === 'initial' ? 'correction' : reason;
}
