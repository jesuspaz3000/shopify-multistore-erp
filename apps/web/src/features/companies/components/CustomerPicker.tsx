'use client';

import type { CustomerListItem } from '@erp/contracts';
import SearchIcon from '@mui/icons-material/Search';
import Autocomplete, { type AutocompleteRenderInputParams } from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { searchCustomers } from '../api/companies.api';
import type { ContactOption } from './location-form-state';

type Base = {
  tenant: string;
  /** Tienda de la empresa: solo sus clientes (null = cualquiera del ERP). */
  shopId: number | null;
  label: string;
  helperText?: string;
  disabled?: boolean;
};

type Props = Base &
  ({ multiple: true; value: ContactOption[]; onChange: (value: ContactOption[]) => void } | { multiple?: false; value: ContactOption | null; onChange: (value: ContactOption | null) => void });

const toOption = (c: CustomerListItem): ContactOption & { detail: string | null } => ({ customerId: c.id, name: c.displayName, detail: c.email ?? c.phone });

/** Buscar clientes (como el "Buscar" de Shopify al elegir el contacto principal o los clientes de una sucursal). */
export default function CustomerPicker(props: Props) {
  const { tenant, shopId, label, helperText, disabled } = props;
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<(ContactOption & { detail?: string | null })[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const timer = setTimeout(() => {
      setLoading(true);
      searchCustomers(tenant, input.trim(), shopId)
        .then((list) => alive && setOptions(list.map(toOption)))
        .catch(() => alive && setOptions([]))
        .finally(() => alive && setLoading(false));
    }, 250);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [open, input, tenant, shopId]);

  type Opt = ContactOption & { detail?: string | null };
  const renderOption = (attrs: React.HTMLAttributes<HTMLLIElement> & { key: React.Key }, o: Opt) => {
    const { key, ...rest } = attrs;
    return (
      <Box component="li" key={key} {...rest}>
        <Box>
          <Typography variant="body2">{o.name}</Typography>
          {o.detail && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {o.detail}
            </Typography>
          )}
        </Box>
      </Box>
    );
  };
  const renderInput = (params: AutocompleteRenderInputParams) => (
    <TextField
      {...params}
      label={label}
      placeholder="Buscar"
      helperText={helperText}
      slotProps={{
        ...params.slotProps,
        input: {
          ...params.slotProps.input,
          startAdornment: (
            <>
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
              {params.slotProps.input.startAdornment}
            </>
          ),
        },
      }}
    />
  );
  const shared = {
    loading,
    open,
    onOpen: () => setOpen(true),
    onClose: () => setOpen(false),
    disabled,
    filterOptions: (x: Opt[]) => x,
    isOptionEqualToValue: (a: Opt, b: Opt) => a.customerId === b.customerId,
    getOptionLabel: (o: Opt) => o.name,
    // Dos clientes pueden llamarse igual: la clave es el id.
    getOptionKey: (o: Opt) => o.customerId,
    onInputChange: (_: unknown, value: string, reason: string) => {
      if (reason !== 'reset') setInput(value);
    },
    noOptionsText: loading ? 'Buscando…' : shopId ? 'No hay clientes de esta tienda con ese nombre' : 'No hay clientes con ese nombre',
    loadingText: 'Buscando…',
    renderOption,
    renderInput,
  };

  if (props.multiple) {
    const { value, onChange } = props;
    return (
      <Autocomplete<Opt, true, false, false>
        multiple
        {...shared}
        options={options}
        value={value}
        onChange={(_, v) => onChange(v.map(({ customerId, name }) => ({ customerId, name })))}
      />
    );
  }
  const { value, onChange } = props;
  return (
    <Autocomplete<Opt, false, false, false>
      {...shared}
      options={options}
      value={value}
      onChange={(_, v) => onChange(v ? { customerId: v.customerId, name: v.name } : null)}
    />
  );
}
