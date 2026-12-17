'use client';

import type { CommentRefOption, CommentRefType } from '@erp/contracts';
import SearchIcon from '@mui/icons-material/Search';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { type ReactNode, useEffect, useState } from 'react';
import { ApiError } from '@/lib/http';
import { searchCommentOptions } from '../api/customers.api';

type Props = {
  tenant: string;
  customerId: number;
  type: CommentRefType;
  /** Ícono de cada fila (en # se usa el de la categoría; en @, las iniciales). */
  icon?: ReactNode;
  onPick: (option: CommentRefOption) => void;
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

/** Buscador de @empleados o #clientes/productos/variantes (busca en el servidor mientras se escribe). */
export default function RefPicker({ tenant, customerId, type, icon, onPick }: Props) {
  const [q, setQ] = useState('');
  const [result, setResult] = useState<{ key: string; options: CommentRefOption[]; error: string | null } | null>(null);
  const [active, setActive] = useState(0);
  const key = `${type}:${q.trim()}`;

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () => {
        searchCommentOptions(tenant, customerId, type, q)
          .then((options) => !cancelled && setResult({ key, options, error: null }))
          .catch((e: unknown) => !cancelled && setResult({ key, options: [], error: e instanceof ApiError ? e.message : 'No se pudo buscar' }));
      },
      q ? 250 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [tenant, customerId, type, q, key]);

  const loading = result?.key !== key;
  const options = result?.options ?? [];

  return (
    <Box sx={{ width: 340, p: 1.5 }}>
      <TextField
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && options[active]) {
            e.preventDefault();
            onPick(options[active]);
          }
        }}
        placeholder="Buscar"
        size="small"
        fullWidth
        autoFocus
        slotProps={{
          htmlInput: { 'aria-label': 'Buscar' },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
            endAdornment: loading ? <CircularProgress size={16} /> : undefined,
          },
        }}
      />
      <List dense role="listbox" aria-label="Resultados" sx={{ maxHeight: 300, overflowY: 'auto', mt: 1, mx: -0.5 }}>
        {options.map((o, i) => (
          <ListItemButton
            key={o.id}
            role="option"
            aria-selected={i === active}
            selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => onPick(o)}
            sx={{ borderRadius: 1.5, gap: 1.5 }}
          >
            {type === 'user' ? <Avatar sx={{ width: 28, height: 28, fontSize: 12, bgcolor: 'primary.main' }}>{initials(o.label)}</Avatar> : icon}
            <ListItemText
              primary={o.label}
              secondary={o.detail}
              slotProps={{ primary: { noWrap: true }, secondary: { noWrap: true } }}
            />
          </ListItemButton>
        ))}
      </List>
      {!loading && options.length === 0 && (
        <Typography variant="body2" sx={{ color: result?.error ? 'error.main' : 'text.secondary', textAlign: 'center', py: 2 }}>
          {result?.error ?? 'Sin resultados'}
        </Typography>
      )}
    </Box>
  );
}
