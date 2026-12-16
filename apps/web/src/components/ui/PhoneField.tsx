'use client';

import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useMemo, useState } from 'react';
import { joinPhone, phoneCountries, splitPhone } from '@/lib/address-regions';

type Props = {
  label?: string;
  /** Teléfono en formato internacional ("+51987654321") o vacío. */
  value: string;
  onChange: (value: string) => void;
  /** País del prefijo cuando aún no hay número (ej. el de la tienda o la dirección). */
  defaultCountry?: string | null;
  error?: boolean;
  helperText?: string;
  disabled?: boolean;
};

/** Sin número aún, el prefijo sigue al país predeterminado (ej. al cambiar el país de la dirección). */
const toParts = (value: string, preferred: string | null) => (value.trim() ? splitPhone(value, preferred) : { country: '', number: '' });

/** Teléfono con selector de país y prefijo, como en Shopify ("Perú (+51)" + número). */
export default function PhoneField({ label = 'Teléfono', value, onChange, defaultCountry, error, helperText, disabled }: Props) {
  const countries = useMemo(() => phoneCountries(), []);
  const [parts, setParts] = useState(() => toParts(value, defaultCountry ?? null));
  const [seen, setSeen] = useState(value);
  // Cambio desde afuera (ej. descartar cambios): se vuelve a separar el número.
  if (value !== seen) {
    setSeen(value);
    if (value !== joinPhone(parts.country || (defaultCountry ?? ''), parts.number)) setParts(toParts(value, parts.country || (defaultCountry ?? null)));
  }
  const country = parts.country || defaultCountry || '';

  const update = (next: { country: string; number: string }) => {
    setParts(next);
    const joined = joinPhone(next.country, next.number);
    setSeen(joined);
    onChange(joined);
  };

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
      <TextField
        select
        label="País"
        value={country}
        onChange={(e) => update({ country: e.target.value, number: parts.number })}
        disabled={disabled}
        error={error}
        sx={{ width: { xs: 130, sm: 190 }, flexShrink: 0 }}
        slotProps={{ select: { native: true }, inputLabel: { shrink: true }, htmlInput: { 'aria-label': `Código de país del ${label.toLowerCase()}` } }}
      >
        <option value="">Código</option>
        {countries.map((c) => (
          <option key={c.code} value={c.code}>
            {c.label} (+{c.prefix})
          </option>
        ))}
      </TextField>
      <TextField
        label={label}
        value={parts.number}
        onChange={(e) => update({ country, number: e.target.value })}
        disabled={disabled}
        error={error}
        helperText={helperText}
        autoComplete="tel-national"
        slotProps={{ htmlInput: { inputMode: 'tel' } }}
        fullWidth
      />
    </Stack>
  );
}
