'use client';

import { type AccountProfile, type UpdateProfileData, updateProfileSchema } from '@erp/contracts';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import type { z } from 'zod';
import PhoneField from '@/components/ui/PhoneField';
import { useZodForm } from '@/hooks/useZodForm';
import { useUiStore } from '@/stores/UiStoreProvider';
import { updateProfile } from '../api/account.api';
import SectionCard from './SectionCard';

type FormValues = { firstName: string; lastName: string; phone: string; jobTitle: string };
// El formulario trabaja solo con textos (vacío = sin dato), un caso del input que acepta el esquema compartido
// (que también admite null): este tipo más estrecho es seguro.
const formSchema = updateProfileSchema as unknown as z.ZodType<UpdateProfileData, FormValues>;

const toValues = (p: AccountProfile): FormValues => ({ firstName: p.firstName, lastName: p.lastName, phone: p.phone ?? '', jobTitle: p.jobTitle ?? '' });

/** Datos personales: nombre, apellido, cargo y teléfono. El correo es de solo lectura (identifica la cuenta). */
export default function ProfileForm({ profile, onChange }: { profile: AccountProfile; onChange: (profile: AccountProfile) => void }) {
  const notify = useUiStore((s) => s.notify);
  const initial = toValues(profile);
  const { values, setField, setValue, fieldErrors, formError, submitting, handleSubmit, reset } = useZodForm(formSchema, initial, async (input, form) => {
    const saved = await updateProfile(input);
    form.reset(toValues(saved));
    onChange(saved);
    notify('Perfil actualizado');
  });
  const dirty = (Object.keys(initial) as (keyof typeof initial)[]).some((k) => values[k].trim() !== initial[k]);

  return (
    <SectionCard icon={<BadgeOutlinedIcon fontSize="small" />} title="Datos personales" description="Así te ven tus compañeros en el sistema.">
      <Box component="form" onSubmit={handleSubmit} noValidate>
        {formError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {formError}
          </Alert>
        )}
        <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
          <TextField
            label="Nombre"
            autoComplete="given-name"
            value={values.firstName}
            onChange={setField('firstName')}
            error={!!fieldErrors.firstName}
            helperText={fieldErrors.firstName}
          />
          <TextField
            label="Apellido"
            autoComplete="family-name"
            value={values.lastName}
            onChange={setField('lastName')}
            error={!!fieldErrors.lastName}
            helperText={fieldErrors.lastName}
          />
          <TextField
            label="Cargo"
            placeholder="Ej. Encargado de bodega"
            autoComplete="organization-title"
            value={values.jobTitle}
            onChange={setField('jobTitle')}
            error={!!fieldErrors.jobTitle}
            helperText={fieldErrors.jobTitle ?? 'Se muestra junto a tu nombre en la barra superior.'}
          />
          <TextField
            label="Correo electrónico"
            value={profile.email}
            disabled
            helperText="Es tu usuario para iniciar sesión; no se puede cambiar."
          />
          <Box sx={{ gridColumn: { sm: '1 / -1' } }}>
            <PhoneField value={values.phone} onChange={(v) => setValue('phone', v)} error={!!fieldErrors.phone} helperText={fieldErrors.phone} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 2.5 }}>
          <Button disabled={!dirty || submitting} onClick={() => reset(initial)}>
            Descartar
          </Button>
          <Button type="submit" variant="contained" disabled={!dirty} loading={submitting}>
            Guardar cambios
          </Button>
        </Box>
      </Box>
    </SectionCard>
  );
}
