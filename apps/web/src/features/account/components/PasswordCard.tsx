'use client';

import { changePasswordSchema, PASSWORD_MIN_LENGTH } from '@erp/contracts';
import GoogleIcon from '@mui/icons-material/Google';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { z } from 'zod';
import { useZodForm } from '@/hooks/useZodForm';
import { useUiStore } from '@/stores/UiStoreProvider';
import { changePassword } from '../api/account.api';
import SectionCard from './SectionCard';

const EMPTY = { currentPassword: '', newPassword: '', confirmPassword: '' };

const schemaFor = (hasPassword: boolean) =>
  changePasswordSchema
    .extend({
      currentPassword: hasPassword ? z.string().min(1, 'Escribe tu contraseña actual').max(128) : z.string().optional(),
      confirmPassword: z.string(),
    })
    .refine((v) => v.newPassword === v.confirmPassword, { path: ['confirmPassword'], message: 'Las contraseñas no coinciden' })
    // A la API van solo la nueva y (si existe) la actual.
    .transform((v) => ({ newPassword: v.newPassword, ...(hasPassword ? { currentPassword: v.currentPassword } : {}) }));

type Props = {
  hasPassword: boolean;
  /** Cuenta de Google vinculada (también sirve para entrar). */
  google: { email: string | null } | null;
  /** Tras cambiarla: la cuenta ya tiene contraseña y las demás sesiones se cerraron. */
  onChanged: (revoked: number) => void;
};

/** Cambiar la contraseña (o crear una si la cuenta entra solo con Google). Cierra las demás sesiones. */
export default function PasswordCard({ hasPassword, google, onChanged }: Props) {
  const notify = useUiStore((s) => s.notify);
  const { values, setField, fieldErrors, formError, submitting, handleSubmit } = useZodForm(schemaFor(hasPassword), EMPTY, async (input, form) => {
    const { revoked } = await changePassword(input);
    form.reset(EMPTY);
    onChanged(revoked);
    const closed = revoked === 0 ? '' : revoked === 1 ? ' Se cerró 1 sesión en otro dispositivo.' : ` Se cerraron ${revoked} sesiones en otros dispositivos.`;
    notify(`${hasPassword ? 'Contraseña cambiada.' : 'Contraseña creada.'}${closed}`);
  });

  return (
    <SectionCard
      id="seguridad"
      icon={<LockOutlinedIcon fontSize="small" />}
      title={hasPassword ? 'Contraseña' : 'Crear contraseña'}
      description={
        hasPassword
          ? 'Al cambiarla se cierran tus sesiones en otros dispositivos.'
          : 'Hoy entras solo con Google. Crea una contraseña para entrar también con tu correo.'
      }
    >
      <Box component="form" onSubmit={handleSubmit} noValidate>
        {formError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {formError}
          </Alert>
        )}
        {/* Usuario oculto: los gestores de contraseñas saben a qué cuenta corresponde. */}
        <input type="text" name="username" autoComplete="username" hidden readOnly />
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          {hasPassword && (
            <TextField
              label="Contraseña actual"
              type="password"
              autoComplete="current-password"
              value={values.currentPassword}
              onChange={setField('currentPassword')}
              error={!!fieldErrors.currentPassword}
              helperText={fieldErrors.currentPassword}
              sx={{ gridColumn: { sm: '1 / -1' } }}
            />
          )}
          <TextField
            label="Nueva contraseña"
            type="password"
            autoComplete="new-password"
            value={values.newPassword}
            onChange={setField('newPassword')}
            error={!!fieldErrors.newPassword}
            helperText={fieldErrors.newPassword ?? `Mínimo ${PASSWORD_MIN_LENGTH} caracteres`}
          />
          <TextField
            label="Repite la nueva contraseña"
            type="password"
            autoComplete="new-password"
            value={values.confirmPassword}
            onChange={setField('confirmPassword')}
            error={!!fieldErrors.confirmPassword}
            helperText={fieldErrors.confirmPassword}
          />
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mt: 2.5, flexWrap: 'wrap' }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <GoogleIcon sx={{ fontSize: 16 }} />
            {google ? `Google vinculado${google.email ? ` (${google.email})` : ''}: también puedes entrar con él.` : 'Sin cuenta de Google vinculada.'}
          </Typography>
          <Button type="submit" variant="contained" loading={submitting} disabled={!values.newPassword}>
            {hasPassword ? 'Cambiar contraseña' : 'Crear contraseña'}
          </Button>
        </Box>
      </Box>
    </SectionCard>
  );
}
