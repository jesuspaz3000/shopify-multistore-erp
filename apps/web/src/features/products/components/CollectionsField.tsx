'use client';

import type { CollectionOption } from '@erp/contracts';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import Chip from '@mui/material/Chip';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import { useState } from 'react';
import { ApiError } from '@/lib/http';
import { createCollection } from '@/features/collections/api/collections.api';

/** Opción "Crear colección «X»" que aparece al escribir un nombre que no existe. */
type Choice = CollectionOption | { create: string };

const filter = createFilterOptions<Choice>({ stringify: (c) => ('create' in c ? c.create : c.title) });
const isSmart = (c: CollectionOption) => c.type === 'SMART';

type Props = {
  tenant: string;
  /** Colecciones de la empresa. */
  options: CollectionOption[];
  value: CollectionOption[];
  onChange: (value: CollectionOption[]) => void;
  disabled?: boolean;
  error?: string;
};

/**
 * Colecciones del producto (como en Shopify): se eligen las manuales o se crea una escribiendo su nombre.
 * Las automáticas se muestran pero no se quitan: Shopify incluye el producto según sus reglas.
 */
export default function CollectionsField({ tenant, options, value, onChange, disabled, error }: Props) {
  const [created, setCreated] = useState<CollectionOption[]>([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const all = [...options, ...created.filter((c) => !options.some((o) => o.id === c.id))];
  const manual = all.filter((c) => !isSmart(c));

  const change = async (next: Choice[]) => {
    setCreateError(null);
    const pending = next.find((c): c is { create: string } => 'create' in c);
    let chosen = next.filter((c): c is CollectionOption => !('create' in c));
    if (pending) {
      setCreating(true);
      try {
        const collection = await createCollection(tenant, { title: pending.create });
        setCreated((prev) => [...prev, collection]);
        chosen = [...chosen, collection];
      } catch (err) {
        setCreateError(err instanceof ApiError ? err.message : 'No se pudo crear la colección');
      } finally {
        setCreating(false);
      }
    }
    // Las automáticas siempre se conservan (no se pueden quitar a mano).
    onChange([...value.filter(isSmart), ...chosen.filter((c) => !isSmart(c))]);
  };

  return (
    <Autocomplete<Choice, true>
      multiple
      disabled={disabled}
      loading={creating}
      options={manual}
      value={value}
      filterSelectedOptions
      isOptionEqualToValue={(a, b) => !('create' in a) && !('create' in b) && a.id === b.id}
      getOptionLabel={(c) => ('create' in c ? c.create : c.title)}
      filterOptions={(list, params) => {
        const filtered = filter(list, params);
        const name = params.inputValue.trim();
        const exists = all.some((c) => c.title.toLowerCase() === name.toLowerCase());
        if (name && !exists) filtered.push({ create: name });
        return filtered;
      }}
      renderOption={({ key, ...props }, c) => (
        <li key={key} {...props}>
          {'create' in c ? <>Crear colección “{c.create}”</> : c.title}
        </li>
      )}
      onChange={(_, next) => void change(next)}
      renderValue={(values, getItemProps) =>
        values.map((c, i) => {
          const { key, onDelete, ...itemProps } = getItemProps({ index: i });
          if ('create' in c) return null;
          return isSmart(c) ? (
            <Tooltip key={key} title="Colección automática: Shopify incluye el producto según sus reglas">
              <Chip size="small" variant="outlined" label={`${c.title} · automática`} {...itemProps} />
            </Tooltip>
          ) : (
            <Chip key={key} size="small" label={c.title} onDelete={onDelete} {...itemProps} />
          );
        })
      }
      renderInput={(params) => (
        <TextField
          {...params}
          label="Colecciones"
          error={!!(createError ?? error)}
          helperText={createError ?? error ?? 'Elige una o escribe un nombre para crearla'}
        />
      )}
    />
  );
}
