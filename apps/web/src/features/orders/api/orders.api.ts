import type {
  DraftOrderCompleteInput,
  DraftOrderDetail,
  DraftOrderSaveInput,
  DraftOrderSaveResult,
  DraftOrderTab,
  DraftOrderUpdateInput,
  OrderCalculateInput,
  OrderCalculation,
  OrderCancelInput,
  OrderCreateInput,
  OrderCreateResult,
  OrderDetail,
  OrderFulfillInput,
  OrderLookupKind,
  OrderLookupResult,
  OrderTab,
  OrderUpdateInput,
} from '@erp/contracts';
import { http } from '@/lib/http';

// Pedidos (Client Components): cada cambio se guarda directamente en Shopify y devuelve el pedido actualizado.
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/orders`;

export const updateOrder = (tenant: string, id: string, input: OrderUpdateInput) => http.put<OrderDetail>(`${base(tenant)}/${id}`, input);

export const markOrderAsPaid = (tenant: string, id: string) => http.post<OrderDetail>(`${base(tenant)}/${id}/mark-paid`);

export const fulfillOrder = (tenant: string, id: string, input: OrderFulfillInput) => http.post<OrderDetail>(`${base(tenant)}/${id}/fulfill`, input);

export const archiveOrder = (tenant: string, id: string, archived: boolean) => http.post<OrderDetail>(`${base(tenant)}/${id}/archive`, { archived });

/** Shopify cancela en segundo plano: puede tardar unos segundos. */
export const cancelOrder = (tenant: string, id: string, input: OrderCancelInput) => http.post<OrderDetail>(`${base(tenant)}/${id}/cancel`, input, { timeout: 30_000 });

export const lookupOrderItems = (tenant: string, shopId: number, kind: OrderLookupKind, q: string) =>
  http.get<OrderLookupResult>(`${base(tenant)}/lookup`, { shopId, kind, q });

export const calculateOrder = (tenant: string, input: OrderCalculateInput) => http.post<OrderCalculation>(`${base(tenant)}/calculate`, input);

export const createOrder = (tenant: string, input: OrderCreateInput) => http.post<OrderCreateResult>(base(tenant), input, { timeout: 30_000 });

// ---------- borradores ----------

const drafts = (tenant: string) => `${base(tenant)}/drafts`;

/** Guardar un pedido nuevo como borrador. */
export const saveDraftOrder = (tenant: string, input: DraftOrderSaveInput) => http.post<DraftOrderSaveResult>(drafts(tenant), input, { timeout: 30_000 });

export const updateDraftOrder = (tenant: string, id: string, input: DraftOrderUpdateInput) => http.put<DraftOrderDetail>(`${drafts(tenant)}/${id}`, input);

/** Guarda lo editado y crea el pedido. */
export const completeDraftOrder = (tenant: string, id: string, input: DraftOrderCompleteInput) =>
  http.post<OrderCreateResult>(`${drafts(tenant)}/${id}/complete`, input, { timeout: 30_000 });

export const deleteDraftOrder = (tenant: string, id: string) => http.delete<void>(`${drafts(tenant)}/${id}`);

// ---------- exportar ----------

function exportUrl(path: string, params: { shop?: string; tab: string; q?: string }): string {
  const search = new URLSearchParams();
  if (params.shop) search.set('shop', params.shop);
  if (params.tab !== 'all') search.set('tab', params.tab);
  if (params.q) search.set('q', params.q);
  const qs = search.toString();
  return `/api${path}/export${qs ? `?${qs}` : ''}`;
}

/** Enlace de descarga del CSV (mismo origen: la cookie de sesión viaja sola). */
export const ordersExportUrl = (tenant: string, params: { shop?: string; tab: OrderTab; q?: string }) => exportUrl(base(tenant), params);

export const draftsExportUrl = (tenant: string, params: { shop?: string; tab: DraftOrderTab; q?: string }) => exportUrl(drafts(tenant), params);
