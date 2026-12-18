import type { ExplorationInput, ReportResult } from '@erp/contracts';
import { http } from '@/lib/http';

// Informes (Client Components): fijar, ejecutar exploraciones y guardarlas.
const base = (tenant: string) => `/tenants/${encodeURIComponent(tenant)}/reports`;

export const pinReport = (tenant: string, key: string, pinned: boolean) => http.put<void>(`${base(tenant)}/${encodeURIComponent(key)}/pin`, { pinned });

export const runExploration = (tenant: string, query: string, shop: string | undefined) => http.post<ReportResult>(`${base(tenant)}/run`, { query, shop });

export const createExploration = (tenant: string, input: ExplorationInput) => http.post<{ key: string }>(`${base(tenant)}/explorations`, input);

export const updateExploration = (tenant: string, key: string, input: ExplorationInput) =>
  http.put<{ key: string }>(`${base(tenant)}/explorations/${encodeURIComponent(key)}`, input);

export const deleteExploration = (tenant: string, key: string) => http.delete<void>(`${base(tenant)}/explorations/${encodeURIComponent(key)}`);
