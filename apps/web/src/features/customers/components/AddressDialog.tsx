'use client';

import { customerAddressSchema } from '@erp/contracts';
import Autocomplete from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Grid from '@mui/material/Grid';
import TextField from '@mui/material/TextField';
import { useMemo, useState } from 'react';
import PhoneField from '@/components/ui/PhoneField';
import { countryZones, findZone, zipLabel, zoneLabel } from '@/lib/address-regions';
import { allCountries } from '@/lib/countries';
import type { AddressDraft } from './customer-form-state';

type Props = {
  /** Dirección a editar (o una nueva vacía); null = cerrado. */
  address: AddressDraft | null;
  isNew: boolean;
  /** Errores que devolvió la API para esta dirección (campo -> mensaje). */
  serverErrors?: Record<string, string>;
  onClose: () => void;
  onSave: (address: AddressDraft) => void;
};

type Field = Exclude<keyof AddressDraft, 'uid' | 'id' | 'isDefault'>;

/** Agregar o editar una dirección del cliente (como el diálogo de Shopify). */
export default function AddressDialog({ address, isNew, serverErrors, onClose, onSave }: Props) {
  return (
    <Dialog open={!!address} onClose={onClose} fullWidth maxWidth="sm">
      {/* Se monta de nuevo en cada apertura: arranca con los datos de esa dirección. */}
      {address && (
        <AddressFields
          key={address.uid}
          initial={address}
          isNew={isNew}
          serverErrors={serverErrors}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </Dialog>
  );
}

function AddressFields({ initial, isNew, serverErrors = {}, onClose, onSave }: Omit<Props, 'address'> & { initial: AddressDraft }) {
  const countries = useMemo(() => allCountries(), []);
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>(serverErrors);
  const zones = countryZones(draft.countryCode);
  const zone = findZone(draft.countryCode, draft.provinceCode, draft.province);

  const set = (patch: Partial<AddressDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !(k in patch))));
  };

  const changeCountry = (countryCode: string) => {
    // La región de otro país no sirve: se limpia (salvo que exista con el mismo código o nombre).
    const kept = findZone(countryCode, draft.provinceCode, draft.province);
    set({ countryCode, province: kept?.name ?? '', provinceCode: kept?.code ?? '' });
  };

  const save = () => {
    const parsed = customerAddressSchema.safeParse(draft);
    const next: Record<string, string> = {};
    if (!parsed.success) for (const issue of parsed.error.issues) next[issue.path.join('.')] ??= issue.message;
    if (!draft.address1.trim() && !draft.city.trim() && !draft.countryCode) next.address1 = 'Escribe la dirección, la ciudad o el país';
    if (zones.length > 0 && !zone && draft.address1.trim()) next.province = `Selecciona ${zoneLabel(draft.countryCode).toLowerCase()}`;
    if (Object.keys(next).length > 0) return setErrors(next);
    onSave(zone ? { ...draft, province: zone.name, provinceCode: zone.code } : draft);
  };

  const text = (field: Field, label: string, autoComplete: string) => (
    <TextField
      label={label}
      value={draft[field]}
      onChange={(e) => set({ [field]: e.target.value })}
      error={!!errors[field]}
      helperText={errors[field]}
      autoComplete={autoComplete}
      fullWidth
    />
  );

  // Ciudad, región y código postal en una fila (como Shopify); sin regiones, ciudad y código postal.
  const third = zones.length > 0 ? { xs: 12, sm: 4 } : { xs: 12, sm: 6 };
  const title = `${isNew ? 'Agregar' : 'Editar'} dirección${draft.isDefault ? ' predeterminada' : ''}`;

  return (
    <>
      <DialogTitle>{title}</DialogTitle>
      <DialogContent>
        <Grid container spacing={2} sx={{ pt: 1 }}>
          <Grid size={12}>
            <Autocomplete
              options={countries}
              value={countries.find((c) => c.code === draft.countryCode) ?? null}
              onChange={(_, country) => changeCountry(country?.code ?? '')}
              getOptionLabel={(c) => c.label}
              isOptionEqualToValue={(a, b) => a.code === b.code}
              renderInput={(params) => (
                <TextField {...params} label="País o región" error={!!errors.countryCode} helperText={errors.countryCode} autoComplete="country" />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>{text('firstName', 'Nombre', 'given-name')}</Grid>
          <Grid size={{ xs: 12, sm: 6 }}>{text('lastName', 'Apellido', 'family-name')}</Grid>
          <Grid size={12}>{text('company', 'Empresa', 'organization')}</Grid>
          <Grid size={12}>{text('address1', 'Dirección', 'address-line1')}</Grid>
          <Grid size={12}>{text('address2', 'Apartamento, local, etc.', 'address-line2')}</Grid>
          <Grid size={third}>{text('city', 'Ciudad', 'address-level2')}</Grid>
          {zones.length > 0 && (
            <Grid size={third}>
              <TextField
                select
                label={zoneLabel(draft.countryCode)}
                value={zone?.code ?? ''}
                onChange={(e) => {
                  const picked = zones.find((z) => z.code === e.target.value);
                  set({ province: picked?.name ?? '', provinceCode: picked?.code ?? '' });
                }}
                error={!!(errors.province || errors.provinceCode)}
                helperText={errors.province ?? errors.provinceCode}
                slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                fullWidth
              >
                <option value="">Selecciona {zoneLabel(draft.countryCode).toLowerCase()}</option>
                {zones.map((z) => (
                  <option key={z.code} value={z.code}>
                    {z.name}
                  </option>
                ))}
              </TextField>
            </Grid>
          )}
          <Grid size={third}>{text('zip', zipLabel(draft.countryCode), 'postal-code')}</Grid>
          {/* Dirección antigua con una región en un país donde Shopify no las usa: se muestra para no perderla. */}
          {zones.length === 0 && draft.province && <Grid size={12}>{text('province', 'Región / provincia', 'address-level1')}</Grid>}
          <Grid size={12}>
            <PhoneField
              value={draft.phone}
              onChange={(phone) => set({ phone })}
              error={!!errors.phone}
              helperText={errors.phone}
            />
          </Grid>
        </Grid>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={save}>
          Guardar
        </Button>
      </DialogActions>
    </>
  );
}
