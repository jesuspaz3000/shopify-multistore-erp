import 'server-only';

import {
  type DraftOrderDetail,
  type DraftOrdersPage,
  type DraftOrdersQuery,
  ORDER_ID_PATTERN,
  type OrderDetail,
  type OrderMetrics,
  type OrdersPage,
  type OrdersQuery,
} from '@erp/contracts';
import { ApiError } from '@/lib/http/errors';
import { getServerHttp } from '@/lib/http/server';
import { toApiParams } from '@/lib/table-query';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/orders`;

export async function getOrdersPage(tenant: string, query: OrdersQuery): Promise<OrdersPage> {
  return (await getServerHttp()).get<OrdersPage>(base(tenant), { ...toApiParams(query), tab: query.tab === 'all' ? undefined : query.tab });
}

export async function getOrderMetrics(tenant: string, shop: string | undefined): Promise<OrderMetrics> {
  return (await getServerHttp()).get<OrderMetrics>(`${base(tenant)}/metrics`, shop ? { shop } : undefined);
}

/** null si no existe (o es de una tienda que el usuario no ve). Otros errores (sin permiso en Shopify...) se lanzan. */
export async function getOrder(tenant: string, orderId: string): Promise<OrderDetail | null> {
  if (!ORDER_ID_PATTERN.test(orderId)) return null;
  try {
    return await (await getServerHttp()).get<OrderDetail>(`${base(tenant)}/${orderId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export async function getDraftOrdersPage(tenant: string, query: DraftOrdersQuery): Promise<DraftOrdersPage> {
  return (await getServerHttp()).get<DraftOrdersPage>(`${base(tenant)}/drafts`, { ...toApiParams(query), tab: query.tab === 'all' ? undefined : query.tab });
}

/** null si no existe (o es de una tienda que el usuario no ve). */
export async function getDraftOrder(tenant: string, draftId: string): Promise<DraftOrderDetail | null> {
  if (!ORDER_ID_PATTERN.test(draftId)) return null;
  try {
    return await (await getServerHttp()).get<DraftOrderDetail>(`${base(tenant)}/drafts/${draftId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
