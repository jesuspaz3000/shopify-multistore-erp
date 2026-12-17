import 'server-only';

import type { Paginated, SegmentListItem, SegmentPreviewInput, SegmentPreviewResponse, SegmentResponse, SegmentsQuery } from '@erp/contracts';
import { ApiError } from '@/lib/http/errors';
import { getServerHttp } from '@/lib/http/server';
import { toApiParams } from '@/lib/table-query';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/customer-segments`;

export async function getSegmentsPage(tenant: string, query: SegmentsQuery): Promise<Paginated<SegmentListItem>> {
  return (await getServerHttp()).get<Paginated<SegmentListItem>>(base(tenant), toApiParams(query));
}

/** null si no existe (o es de otra empresa). */
export async function getSegment(tenant: string, segmentId: string): Promise<SegmentResponse | null> {
  if (!/^\d+$/.test(segmentId)) return null;
  try {
    return await (await getServerHttp()).get<SegmentResponse>(`${base(tenant)}/${segmentId}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** Primer conteo y página de clientes del segmento (al abrirlo). */
export async function previewSegmentOnServer(tenant: string, input: SegmentPreviewInput): Promise<SegmentPreviewResponse> {
  return (await getServerHttp()).post<SegmentPreviewResponse>(`${base(tenant)}/preview`, input);
}
