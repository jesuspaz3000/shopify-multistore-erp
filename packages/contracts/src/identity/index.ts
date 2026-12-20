import { z } from 'zod';

// ---------- Campos reutilizables ----------

export const emailSchema = z.string().trim().toLowerCase().max(255).pipe(z.email('Email inválido'));

// Reglas de contraseña: largo antes que complejidad (recomendación NIST 800-63B).
export const PASSWORD_MIN_LENGTH = 10;
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Mínimo ${PASSWORD_MIN_LENGTH} caracteres`)
  .max(128, 'Máximo 128 caracteres');

const personNameSchema = z.string().trim().min(1, 'Requerido').max(100);

// ---------- Requests ----------

export const registerSchema = z.object({
  companyName: z.string().trim().min(2, 'Mínimo 2 caracteres').max(255),
  firstName: personNameSchema,
  lastName: personNameSchema,
  email: emailSchema,
  password: passwordSchema,
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  // En login no se validan reglas de complejidad: solo que venga algo.
  password: z.string().min(1, 'Requerido').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

// ---------- Responses ----------

export type SessionUser = {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  emailVerified: boolean;
  /** Administrador de la plataforma (por encima de las empresas). */
  isSuperuser: boolean;
  /** Ruta (en la API) de la foto de perfil; null = se muestran las iniciales. */
  avatarUrl: string | null;
  jobTitle: string | null;
};

export type TenantMembership = {
  tenantId: number;
  slug: string;
  companyName: string;
  /** Moneda de reporte de la empresa (precios de lista y costos del catálogo maestro). */
  reportingCurrency: string;
  role: string;
  /** Permisos del rol en esta empresa ('*' = todos). */
  permissions: string[];
  allShopsAccess: boolean;
};

/** Opciones de inicio de sesión disponibles (pública: la usa la pantalla de login). */
export type AuthConfigResponse = {
  signupEnabled: boolean;
  googleEnabled: boolean;
};

export type MeResponse = {
  user: SessionUser;
  memberships: TenantMembership[];
};

// ---------- Mi perfil ----------

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Máximo ${max} caracteres`)
    .nullish()
    .transform((v) => (v ? v : null));

export const updateProfileSchema = z.object({
  firstName: personNameSchema,
  lastName: personNameSchema,
  phone: optionalText(50),
  jobTitle: optionalText(100),
});
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
export type UpdateProfileData = z.output<typeof updateProfileSchema>;

/** Sin contraseña (entra solo con Google) no se pide la actual: se crea una. */
export const changePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: passwordSchema,
});
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/** Foto de perfil: JPG, PNG o WebP de hasta 5 MB. */
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

export type AccountProfile = {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  jobTitle: string | null;
  avatarUrl: string | null;
  emailVerified: boolean;
  isSuperuser: boolean;
  /** Tiene contraseña (si no, entra solo con Google). */
  hasPassword: boolean;
  /** Cuenta de Google vinculada (correo). */
  google: { email: string | null } | null;
  createdAt: string;
  lastLoginAt: string | null;
};

export type AccountSession = {
  id: string;
  /** La sesión de este navegador. */
  current: boolean;
  authMethod: 'PASSWORD' | 'GOOGLE';
  /** "Chrome en Windows". */
  device: string;
  ipAddress: string | null;
  createdAt: string;
  lastSeenAt: string;
};

export type RevokeSessionsResult = { revoked: number };
