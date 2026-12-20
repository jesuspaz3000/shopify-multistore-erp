// Página de inicio (Resumen): lo pendiente y los números del negocio. Los indicadores de ventas vienen de AnalyticsSummary.
import { z } from 'zod';

export const homeQuerySchema = z.object({
  shop: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-z0-9-]+$/)
    .optional()
    .catch(undefined),
});
export type HomeQuery = z.output<typeof homeQuerySchema>;

export type HomeShopRef = { id: number; name: string };

/** Cada parte es null si el rol no puede verla. */
export type HomeOverview = {
  shops: {
    total: number;
    connected: number;
    /** Conectadas a las que les faltan permisos de la app de Shopify. */
    missingScopes: (HomeShopRef & { scopes: string[] })[];
  };
  products: { total: number; active: number; outOfStock: number } | null;
  customers: { total: number } | null;
  locations: { total: number } | null;
  /** Pedidos y borradores leídos de Shopify (las tiendas que fallan se listan aparte). */
  orders: { toFulfill: number; unpaid: number; openDrafts: number | null; failed: (HomeShopRef & { message: string })[] } | null;
  /** Envíos ERP -> Shopify con problemas. */
  sync: { failed: number; retrying: number } | null;
};

/** Pedidos pendientes (de las tiendas conectadas que ve el usuario). */
export type OrderPendingCounts = NonNullable<HomeOverview['orders']>;
