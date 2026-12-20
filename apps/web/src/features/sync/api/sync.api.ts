import type { SyncActionResult, SyncQueueKind, SyncRetryAllData } from '@erp/contracts';
import { http } from '@/lib/http';

const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/sync`;

export const retrySyncIssue = (tenant: string, kind: SyncQueueKind, id: number) => http.post<SyncActionResult>(`${base(tenant)}/issues/${kind}/${id}/retry`);

export const discardSyncIssue = (tenant: string, kind: SyncQueueKind, id: number) => http.post<SyncActionResult>(`${base(tenant)}/issues/${kind}/${id}/discard`);

export const retryAllSync = (tenant: string, input: SyncRetryAllData) => http.post<SyncActionResult>(`${base(tenant)}/retry`, input);
