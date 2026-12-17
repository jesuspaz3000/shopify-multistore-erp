import 'server-only';

import type { DiscountResponse, DiscountsPage, DiscountsQuery } from '@erp/contracts';
import { ApiError } from '@/lib/http/errors';
import { getServerHttp } from '@/lib/http/server';
import { toApiParams } from '@/lib/table-query';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/discounts`;

export async function getDiscountsPage(tenant: string, query: DiscountsQuery): Promise<DiscountsPage> {
  return (await getServerHttp()).get<DiscountsPage>(base(tenant), { ...toApiParams(query), status: query.status === 'all' ? undefined : query.status });
}

/** null si no existe (o es de una tienda que el usuario no ve). Otros errores (sin permiso en Shopify...) se lanzan. */
export async function getDiscount(tenant: string, discountId: string): Promise<DiscountResponse | null> {
  if (!/^\d+-[ca]\d+$/.test(discountId)) return null;
  try {
    return await (await getServerHttp()).get<DiscountResponse>(`${base(tenant)}/${discountId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
