import 'server-only';

import type { AccountProfile, AccountSession } from '@erp/contracts';
import { getServerHttp } from '@/lib/http/server';

/** Datos de la propia cuenta (no dependen de la empresa). */
export async function getAccountProfile() {
  return (await getServerHttp()).get<AccountProfile>('/account');
}

/** Sesiones abiertas de la cuenta; la de este navegador primero. */
export async function getAccountSessions() {
  return (await getServerHttp()).get<AccountSession[]>('/account/sessions');
}
