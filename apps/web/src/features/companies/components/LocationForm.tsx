'use client';

import type { CompanyResponse } from '@erp/contracts';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createLocation, deleteLocation, updateLocation } from '../api/companies.api';
import LocationFields, { Section } from './LocationFields';
import { copyFrom, emptyLocation, fieldOf, type LocationDraft, locationDraft, toLocationInput } from './location-form-state';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers/companies/{id} */
  companyPath: string;
  company: CompanyResponse;
  /** null = sucursal nueva. */
  locationId: number | null;
  canWrite: boolean;
};

/** "Nueva sucursal para X" o editar una sucursal, como en Shopify. */
export default function LocationForm({ tenant, companyPath, company, locationId, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const current = locationId ? company.locations.find((l) => l.id === locationId) : undefined;
  const [draft, setDraft] = useState<LocationDraft>(() => (current ? locationDraft(current) : emptyLocation()));
  const [copy, setCopy] = useState<number | ''>('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<typeof current | null>(null);
  const disabled = saving || !canWrite;
  const patch = (p: Partial<LocationDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
    // Al corregir un campo se quita su error.
    setErrors((e) => (Object.keys(p).some((k) => k in e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !(k in p))) : e));
  };

  const fail = (e: unknown, fallback: string) => {
    if (!(e instanceof ApiError)) return setError(fallback);
    const mapped: Record<string, string> = {};
    for (const [path, message] of Object.entries(e.fieldErrors)) {
      const field = fieldOf(`location.${path}`);
      if (field) mapped[field] ??= message;
    }
    setErrors(mapped);
    setError(e.message);
  };

  const save = async () => {
    if (!draft.name.trim()) return setErrors({ name: 'Escribe el nombre de la sucursal' });
    setSaving(true);
    setError(null);
    setErrors({});
    try {
      const input = { ...toLocationInput(draft), version: company.version };
      if (current) await updateLocation(tenant, company.id, current.id, input);
      else await createLocation(tenant, company.id, input);
      notify(current ? 'Sucursal guardada' : 'Sucursal agregada');
      router.push(companyPath);
      router.refresh();
    } catch (e) {
      fail(e, 'No se pudo guardar la sucursal');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!current) return;
    setSaving(true);
    try {
      await deleteLocation(tenant, company.id, current.id, company.version);
      notify('Sucursal eliminada');
      setConfirmDelete(null);
      router.push(companyPath);
      router.refresh();
    } catch (e) {
      setConfirmDelete(null);
      fail(e, 'No se pudo eliminar la sucursal');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Stack spacing={3} sx={{ maxWidth: 820, mx: 'auto', width: '100%' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <LinkButton href={companyPath} aria-label={`Volver a ${company.name}`} variant="outlined" sx={{ minWidth: 0, px: 1, borderRadius: 2 }}>
          <ArrowBackIcon fontSize="small" />
        </LinkButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>
          {current ? current.name : `Nueva sucursal para ${company.name}`}
        </Typography>
      </Stack>

      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {!current && company.locations.length > 0 && (
        <Section>
          <FormControlLabel
            control={
              <Checkbox
                checked={copy !== ''}
                disabled={disabled}
                onChange={(e) => {
                  const from = e.target.checked ? company.locations[0] : undefined;
                  setCopy(from?.id ?? '');
                  if (from) patch(copyFrom(from));
                }}
              />
            }
            label={
              <>
                <Typography variant="body2">Copiar una sucursal existente</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  Usa los clientes, la configuración de pago, las condiciones de pago y la configuración fiscal de otra sucursal.
                </Typography>
              </>
            }
          />
          {copy !== '' && company.locations.length > 1 && (
            <TextField
              select
              label="Sucursal"
              value={copy}
              onChange={(e) => {
                const from = company.locations.find((l) => l.id === Number(e.target.value))!;
                setCopy(from.id);
                patch(copyFrom(from));
              }}
              disabled={disabled}
              sx={{ mt: 2 }}
              fullWidth
            >
              {company.locations.map((l) => (
                <MenuItem key={l.id} value={l.id}>
                  {l.name}
                </MenuItem>
              ))}
            </TextField>
          )}
        </Section>
      )}

      <LocationFields tenant={tenant} shopId={company.shop?.id ?? null} value={draft} onChange={patch} errors={errors} disabled={disabled} />

      {canWrite && (
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', pb: 4 }}>
          {current && company.locations.length > 1 && (
            <Button color="error" variant="outlined" disabled={saving} onClick={() => setConfirmDelete(current)} sx={{ mr: 'auto' }}>
              Eliminar sucursal
            </Button>
          )}
          <LinkButton href={companyPath} variant="outlined" disabled={saving}>
            Cancelar
          </LinkButton>
          <Button variant="contained" onClick={() => void save()} loading={saving}>
            Guardar
          </Button>
        </Stack>
      )}

      <ConfirmDialog
        item={confirmDelete ?? null}
        title={(l) => `¿Eliminar la sucursal "${l.name}"?`}
        description={() => (company.shop ? 'También se eliminará en su tienda Shopify. Los clientes no se eliminan.' : 'Los clientes no se eliminan.')}
        confirmLabel="Eliminar"
        busy={saving}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(null)}
      />
    </Stack>
  );
}
