import type { SegmentCreateInput, SegmentPreviewInput, SegmentPreviewResponse, SegmentResponse, SegmentUpdateInput } from '@erp/contracts';
import { http } from '@/lib/http';

// Mutaciones de segmentos (Client Components). Después de cada una, refrescar la ruta con router.refresh().
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/customer-segments`;

export const createSegment = (tenant: string, input: SegmentCreateInput) => http.post<SegmentResponse>(base(tenant), input);

export const updateSegment = (tenant: string, id: number, input: SegmentUpdateInput) => http.put<SegmentResponse>(`${base(tenant)}/${id}`, input);

export const duplicateSegment = (tenant: string, id: number) => http.post<SegmentResponse>(`${base(tenant)}/${id}/duplicate`);

export const deleteSegments = (tenant: string, ids: number[]) => http.post<{ affected: number }>(`${base(tenant)}/bulk-delete`, { ids });

export const retrySegmentPush = (tenant: string, id: number) => http.post<{ queued: number }>(`${base(tenant)}/${id}/shopify-retry`);

/** Cuántos clientes cumplen una condición (sin guardarla) y una página de ellos. */
export const previewSegment = (tenant: string, input: SegmentPreviewInput) => http.post<SegmentPreviewResponse>(`${base(tenant)}/preview`, input);
