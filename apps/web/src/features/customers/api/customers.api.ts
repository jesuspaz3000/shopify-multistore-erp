import type { CommentRef, CommentRefOption, CommentRefType, CustomerInput, CustomerResponse, ProductBulkResponse, RetryProductPushResponse } from '@erp/contracts';
import { http } from '@/lib/http';

// Mutaciones de clientes (Client Components). Después de cada una, refrescar la ruta con router.refresh().
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/customers`;

export const createCustomer = (tenant: string, input: CustomerInput) => http.post<CustomerResponse>(base(tenant), input);

export const updateCustomer = (tenant: string, id: number, input: CustomerInput) => http.put<CustomerResponse>(`${base(tenant)}/${id}`, input);

export const deleteCustomers = (tenant: string, ids: number[]) => http.post<ProductBulkResponse>(`${base(tenant)}/bulk-delete`, { ids });

/** Vuelve a enviar el cliente a su tienda Shopify. */
export const retryCustomerPush = (tenant: string, id: number) => http.post<RetryProductPushResponse>(`${base(tenant)}/${id}/shopify-push`);

/** Comentario interno en la cronología (solo lo ve el equipo): texto, @menciones/#referencias y adjuntos. */
export function addCustomerComment(tenant: string, id: number, comment: { body: string; refs: CommentRef[]; files: File[] }): Promise<CustomerResponse> {
  const form = new FormData();
  form.append('body', comment.body);
  form.append('refs', JSON.stringify(comment.refs));
  for (const file of comment.files) form.append('files', file);
  return http.upload<CustomerResponse>(`${base(tenant)}/${id}/comments`, form);
}

export const deleteCustomerComment = (tenant: string, id: number, commentId: number) => http.delete<void>(`${base(tenant)}/${id}/comments/${commentId}`);

/** Buscador de @ (type=user) y # (customer, product, variant). */
export const searchCommentOptions = (tenant: string, id: number, type: CommentRefType, q: string) =>
  http.get<CommentRefOption[]>(`${base(tenant)}/${id}/comments/options`, { type, ...(q.trim() ? { q: q.trim() } : {}) });

/** Archivo adjunto (por el proxy /api: mismo origen, lleva la sesión). */
export const commentAttachmentUrl = (tenant: string, id: number, commentId: number, attachmentId: number) =>
  `/api${base(tenant)}/${id}/comments/${commentId}/attachments/${attachmentId}`;
