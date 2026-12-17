'use client';

import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import PhoneField from '@/components/ui/PhoneField';
import { LANGUAGES, languageName } from '../customer-labels';
import type { CustomerFormState } from './customer-form-state';

export type ContactDraft = Pick<CustomerFormState, 'firstName' | 'lastName' | 'locale' | 'email' | 'phone' | 'emailMarketing' | 'smsMarketing'>;

type Props = {
  open: boolean;
  initial: ContactDraft;
  saving: boolean;
  /** Errores de la API por campo y el mensaje general. */
  errors: Record<string, string>;
  error: string | null;
  onClose: () => void;
  onSave: (draft: ContactDraft) => void;
};

/** "Editar información de contacto", como en Shopify. */
export default function ContactDialog({ open, ...rest }: Props) {
  return (
    <Dialog open={open} onClose={rest.saving ? undefined : rest.onClose} fullWidth maxWidth="sm">
      {/* Se monta en cada apertura: arranca con los datos guardados. */}
      {open && <ContactFields {...rest} />}
    </Dialog>
  );
}

function ContactFields({ initial, saving, errors: serverErrors, error, onClose, onSave }: Omit<Props, 'open'>) {
  const [draft, setDraft] = useState(initial);
  const [cleared, setCleared] = useState<string[]>([]);
  const [seenErrors, setSeenErrors] = useState(serverErrors);
  // Errores nuevos de la API (otro intento de guardar): se muestran todos otra vez.
  if (seenErrors !== serverErrors) {
    setSeenErrors(serverErrors);
    setCleared([]);
  }
  const errors = Object.fromEntries(Object.entries(serverErrors).filter(([k]) => !cleared.includes(k)));
  // Idioma guardado que no está en la lista (ej. "sv"): se ofrece igual para no perderlo.
  const languages = draft.locale && !LANGUAGES.some((l) => l.code === draft.locale) ? [...LANGUAGES, { code: draft.locale, label: languageName(draft.locale) }] : LANGUAGES;

  const set = (patch: Partial<ContactDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setCleared((prev) => [...prev, ...Object.keys(patch)]);
  };

  return (
    <>
      <DialogTitle>Editar información de contacto</DialogTitle>
      <DialogContent>
        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField label="Nombre" value={draft.firstName} onChange={(e) => set({ firstName: e.target.value })} error={!!errors.firstName} helperText={errors.firstName} autoComplete="off" fullWidth />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField label="Apellido" value={draft.lastName} onChange={(e) => set({ lastName: e.target.value })} error={!!errors.lastName} helperText={errors.lastName} autoComplete="off" fullWidth />
          </Grid>
          <Grid size={12}>
            <TextField
              select
              label="Idioma"
              value={draft.locale}
              onChange={(e) => set({ locale: e.target.value })}
              error={!!errors.locale}
              helperText={errors.locale ?? 'El cliente recibirá las notificaciones en este idioma'}
              slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
              fullWidth
            >
              <option value="">El de la tienda</option>
              {languages.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </TextField>
          </Grid>
          <Grid size={12}>
            <TextField
              label="Email"
              type="email"
              value={draft.email}
              onChange={(e) => set({ email: e.target.value, ...(e.target.value ? {} : { emailMarketing: false }) })}
              error={!!errors.email}
              helperText={errors.email}
              autoComplete="off"
              fullWidth
            />
          </Grid>
          <Grid size={12}>
            <PhoneField
              value={draft.phone}
              onChange={(phone) => set({ phone, ...(phone ? {} : { smsMarketing: false }) })}
              error={!!errors.phone}
              helperText={errors.phone}
            />
          </Grid>
        </Grid>
        <Stack sx={{ mt: 1.5 }}>
          <FormControlLabel
            disabled={!draft.email.trim()}
            control={<Checkbox checked={draft.emailMarketing} onChange={(e) => set({ emailMarketing: e.target.checked })} />}
            label="El cliente aceptó recibir correos de marketing"
          />
          {errors.emailMarketing && (
            <Typography variant="caption" sx={{ color: 'error.main' }}>
              {errors.emailMarketing}
            </Typography>
          )}
          <FormControlLabel
            disabled={!draft.phone.trim()}
            control={<Checkbox checked={draft.smsMarketing} onChange={(e) => set({ smsMarketing: e.target.checked })} />}
            label="El cliente aceptó recibir mensajes SMS de marketing"
          />
          {errors.smsMarketing && (
            <Typography variant="caption" sx={{ color: 'error.main' }}>
              {errors.smsMarketing}
            </Typography>
          )}
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            Suscribe al cliente solo si te dio su permiso.
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={() => onSave(draft)} loading={saving}>
          Guardar
        </Button>
      </DialogActions>
    </>
  );
}
