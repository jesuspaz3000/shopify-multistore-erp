import type { AccountProfile, ChangePasswordInput, RevokeSessionsResult, UpdateProfileData } from '@erp/contracts';
import { http } from '@/lib/http';

export const updateProfile = (input: UpdateProfileData) => http.patch<AccountProfile>('/account', input);

/** Cambia (o crea, si la cuenta entra solo con Google) la contraseña. Cierra las demás sesiones. */
export const changePassword = (input: ChangePasswordInput) => http.put<RevokeSessionsResult>('/account/password', input);

/** Sube la foto de perfil (multipart). El servidor verifica el tipo real por los bytes. */
export function uploadAvatar(file: File): Promise<AccountProfile> {
  const form = new FormData();
  form.append('file', file);
  return http.upload<AccountProfile>('/account/avatar', form, 'PUT');
}

export const removeAvatar = () => http.delete<AccountProfile>('/account/avatar');

export const revokeSession = (sessionId: string) => http.delete<void>(`/account/sessions/${encodeURIComponent(sessionId)}`);

export const revokeOtherSessions = () => http.post<RevokeSessionsResult>('/account/sessions/revoke-others');
