import { BadRequestException, Inject, Injectable, NotFoundException, UnauthorizedException, UnsupportedMediaTypeException } from '@nestjs/common';
import { type AccountProfile, type AccountSession, AVATAR_MAX_BYTES, type ChangePasswordInput, type RevokeSessionsResult, type UpdateProfileData } from '@erp/contracts';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { DB, type Database } from '../../../shared/database/database.module.js';
import type { AuthContext, RequestMeta } from '../../../shared/http/request-context.js';
import { sniffImage } from '../../../shared/storage/image-sniff.js';
import { MediaStorage } from '../../../shared/storage/media-storage.js';
import { AuditService } from '../../audit/audit.service.js';
import { PasswordService } from '../auth/password.service.js';
import { userIdentities, userSessions, users, type UserRow } from '../identity.schema.js';
import { describeUserAgent } from './user-agent.js';

/** Ruta (en la API) de la foto de perfil; `v` cambia con cada foto nueva (el navegador puede guardarla). */
export const avatarUrl = (user: Pick<UserRow, 'avatarKey' | 'avatarUpdatedAt'>) =>
  user.avatarKey ? `/account/avatar?v=${user.avatarUpdatedAt?.getTime() ?? 0}` : null;

/** Formatos admitidos para la foto (GIF no: una foto animada en el menú distrae). */
const AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Mi perfil: datos personales, foto, contraseña y sesiones abiertas del usuario de la sesión. */
@Injectable()
export class AccountService {
  constructor(
    @Inject(DB) private readonly db: Database,
    private readonly passwords: PasswordService,
    private readonly storage: MediaStorage,
    private readonly audit: AuditService,
  ) {}

  async profile(userId: number): Promise<AccountProfile> {
    const user = await this.user(userId);
    const [google] = await this.db
      .select({ email: userIdentities.email })
      .from(userIdentities)
      .where(and(eq(userIdentities.userId, userId), eq(userIdentities.provider, 'GOOGLE')));
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone,
      jobTitle: user.jobTitle,
      avatarUrl: avatarUrl(user),
      emailVerified: !!user.emailVerifiedAt,
      isSuperuser: user.isSuperuser,
      hasPassword: !!user.passwordHash,
      google: google ? { email: google.email } : null,
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    };
  }

  async update(auth: AuthContext, input: UpdateProfileData, meta: RequestMeta): Promise<AccountProfile> {
    const before = await this.user(auth.user.id);
    await this.db.update(users).set({ ...input, updatedAt: new Date() }).where(eq(users.id, auth.user.id));
    const changes = Object.fromEntries(
      (Object.keys(input) as (keyof UpdateProfileData)[]).filter((k) => before[k] !== input[k]).map((k) => [k, { from: before[k], to: input[k] }]),
    );
    if (Object.keys(changes).length) await this.record(auth, 'PROFILE_UPDATE', meta, changes);
    return this.profile(auth.user.id);
  }

  /**
   * Cambia (o crea, si entra solo con Google) la contraseña y cierra las demás sesiones:
   * si alguien más la conocía, queda fuera.
   */
  async changePassword(auth: AuthContext, input: ChangePasswordInput, meta: RequestMeta): Promise<RevokeSessionsResult> {
    const user = await this.user(auth.user.id);
    if (user.passwordHash) {
      if (!input.currentPassword) throw new BadRequestException('Escribe tu contraseña actual');
      if (!(await this.passwords.verify(user.passwordHash, input.currentPassword))) throw new BadRequestException('La contraseña actual no es correcta');
      if (await this.passwords.verify(user.passwordHash, input.newPassword)) throw new BadRequestException('La nueva contraseña debe ser distinta de la actual');
    }
    await this.db
      .update(users)
      .set({ passwordHash: await this.passwords.hash(input.newPassword), failedLoginAttempts: 0, lockedUntil: null, updatedAt: new Date() })
      .where(eq(users.id, user.id));
    const revoked = await this.revokeOthers(auth);
    await this.record(auth, user.passwordHash ? 'PASSWORD_CHANGE' : 'PASSWORD_SET', meta, { otherSessionsClosed: revoked });
    return { revoked };
  }

  async uploadAvatar(auth: AuthContext, file: { buffer: Buffer; size: number } | undefined, meta: RequestMeta): Promise<AccountProfile> {
    if (!file || file.size === 0) throw new BadRequestException('Adjunta una imagen');
    if (file.size > AVATAR_MAX_BYTES) throw new BadRequestException('La foto supera los 5 MB');
    const image = sniffImage(file.buffer);
    if (!image || !AVATAR_TYPES.has(image.mimeType)) throw new UnsupportedMediaTypeException('Formato no admitido: sube una foto JPG, PNG o WebP');
    const user = await this.user(auth.user.id);
    const key = `avatars/${user.id}/${randomUUID()}.${image.ext}`;
    await this.storage.put(key, file.buffer, image.mimeType);
    await this.db.update(users).set({ avatarKey: key, avatarUpdatedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
    if (user.avatarKey) await this.storage.delete(user.avatarKey).catch(() => undefined);
    await this.record(auth, 'AVATAR_UPDATE', meta);
    return this.profile(user.id);
  }

  async removeAvatar(auth: AuthContext, meta: RequestMeta): Promise<AccountProfile> {
    const user = await this.user(auth.user.id);
    if (user.avatarKey) {
      await this.db.update(users).set({ avatarKey: null, avatarUpdatedAt: new Date(), updatedAt: new Date() }).where(eq(users.id, user.id));
      await this.storage.delete(user.avatarKey).catch(() => undefined);
      await this.record(auth, 'AVATAR_REMOVE', meta);
    }
    return this.profile(user.id);
  }

  async openAvatar(userId: number) {
    const user = await this.user(userId);
    const file = user.avatarKey ? await this.storage.open(user.avatarKey) : null;
    if (!file || !user.avatarKey) throw new NotFoundException('Sin foto de perfil');
    const ext = user.avatarKey.split('.').pop();
    return { ...file, mimeType: ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg' };
  }

  /** Sesiones abiertas (no cerradas ni vencidas), la actual primero. */
  async sessions(auth: AuthContext): Promise<AccountSession[]> {
    const rows = await this.db
      .select()
      .from(userSessions)
      .where(and(eq(userSessions.userId, auth.user.id), isNull(userSessions.revokedAt), gt(userSessions.expiresAt, new Date())))
      .orderBy(desc(userSessions.lastSeenAt));
    return rows
      .map((r) => ({
        id: r.id,
        current: r.id === auth.sessionId,
        authMethod: r.authMethod === 'GOOGLE' ? ('GOOGLE' as const) : ('PASSWORD' as const),
        device: describeUserAgent(r.userAgent),
        ipAddress: r.ipAddress,
        createdAt: r.createdAt.toISOString(),
        lastSeenAt: r.lastSeenAt.toISOString(),
      }))
      .sort((a, b) => Number(b.current) - Number(a.current));
  }

  async revokeSession(auth: AuthContext, sessionId: string, meta: RequestMeta): Promise<void> {
    if (sessionId === auth.sessionId) throw new BadRequestException('Para cerrar esta sesión usa "Cerrar sesión"');
    const result = await this.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.id, sessionId), eq(userSessions.userId, auth.user.id), isNull(userSessions.revokedAt)))
      .returning({ id: userSessions.id });
    if (!result.length) throw new NotFoundException('Sesión no encontrada');
    await this.record(auth, 'SESSION_REVOKE', meta);
  }

  async revokeOtherSessions(auth: AuthContext, meta: RequestMeta): Promise<RevokeSessionsResult> {
    const revoked = await this.revokeOthers(auth);
    if (revoked) await this.record(auth, 'SESSION_REVOKE_OTHERS', meta, { revoked });
    return { revoked };
  }

  // ---------- internos ----------

  private async revokeOthers(auth: AuthContext): Promise<number> {
    const result = await this.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, auth.user.id), ne(userSessions.id, auth.sessionId), isNull(userSessions.revokedAt)))
      .returning({ id: userSessions.id });
    return result.length;
  }

  private async user(id: number): Promise<UserRow> {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    if (!user) throw new UnauthorizedException('Sesión inválida o expirada');
    return user;
  }

  private record(auth: AuthContext, action: string, meta: RequestMeta, changes?: Record<string, unknown>) {
    return this.audit.record({ userId: auth.user.id, source: 'ERP_USER', entityType: 'User', entityId: auth.user.id, action, changes, ipAddress: meta.ipAddress });
  }
}
