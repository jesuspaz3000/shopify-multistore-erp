'use client';

import CheckIcon from '@mui/icons-material/Check';
import CurrencyExchangeIcon from '@mui/icons-material/CurrencyExchange';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import InputAdornment from '@mui/material/InputAdornment';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import ListSubheader from '@mui/material/ListSubheader';
import Popover from '@mui/material/Popover';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';

/** "$" para USD, "S/" para PEN, "؋" para AFN… (vacío si coincide con el código). */
export function currencySymbol(code: string): string {
  try {
    const symbol = new Intl.NumberFormat('es', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? '';
    return symbol === code ? '' : symbol;
  } catch {
    return '';
  }
}

type Currency = { code: string; label: string; search: string };
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
let cache: Currency[] | null = null;

/** Todas las monedas que conoce el navegador, con su nombre en español: "Dólar estadounidense (USD $)". */
function allCurrencies(): Currency[] {
  if (cache) return cache;
  const names = new Intl.DisplayNames('es', { type: 'currency' });
  cache = Intl.supportedValuesOf('currency')
    .map((code) => {
      const name = names.of(code) ?? code;
      const label = `${name.charAt(0).toUpperCase()}${name.slice(1)} (${[code, currencySymbol(code)].filter(Boolean).join(' ')})`;
      return { code, label, search: fold(`${name} ${code}`) };
    })
    .sort((a, b) => a.code.localeCompare(b.code));
  return cache;
}

type Props = {
  /** Moneda con la que se muestran los importes. */
  value: string;
  /** Moneda de la tienda: elegirla quita la conversión. */
  shopCurrency: string;
  onChange: (code: string) => void;
};

/** Botón "USD $" que despliega las monedas (como en Shopify): Shopify convierte los importes con WITH CURRENCY. */
export default function CurrencyPicker({ value, shopCurrency, onChange }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [term, setTerm] = useState('');
  const close = () => {
    setAnchor(null);
    setTerm('');
  };
  const pick = (code: string) => {
    close();
    if (code !== value) onChange(code);
  };

  const list = anchor ? allCurrencies() : [];
  const q = fold(term.trim());
  const matches = q ? list.filter((c) => c.search.includes(q)) : list;
  const shop = list.find((c) => c.code === shopCurrency);
  const showShop = !!shop && (!q || shop.search.includes(q));

  const item = (c: Currency) => (
    <ListItemButton key={c.code} selected={c.code === value} onClick={() => pick(c.code)} sx={{ borderRadius: 2, mx: 1, py: 0.75 }}>
      <ListItemText primary={c.label} slotProps={{ primary: { variant: 'body2', sx: { fontWeight: c.code === value ? 600 : undefined } } }} />
      {c.code === value && <CheckIcon fontSize="small" sx={{ ml: 1 }} />}
    </ListItemButton>
  );

  return (
    <>
      <Button
        size="small"
        variant="outlined"
        color="inherit"
        startIcon={<CurrencyExchangeIcon />}
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-label={`Moneda: ${value}`}
        aria-haspopup="dialog"
        aria-expanded={!!anchor}
        sx={{ borderRadius: 5, textTransform: 'none', fontWeight: 500, borderColor: 'divider' }}
      >
        {[value, currencySymbol(value)].filter(Boolean).join(' ')}
      </Button>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: 300, maxWidth: 'calc(100vw - 32px)', mt: 0.5, borderRadius: 3 }, role: 'dialog', 'aria-label': 'Elegir moneda' } }}
      >
        <Box sx={{ p: 1.5, pb: 1 }}>
          <TextField
            autoFocus
            size="small"
            fullWidth
            placeholder="Buscar una moneda"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              // Sin esto, el foco vuelve al botón y el mismo Enter abre la lista otra vez.
              e.preventDefault();
              if (matches.length === 1) pick(matches[0]!.code);
            }}
            slotProps={{
              htmlInput: { 'aria-label': 'Buscar una moneda' },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
        </Box>
        <List dense sx={{ maxHeight: 360, overflowY: 'auto', pt: 0 }} aria-label="Monedas">
          {showShop && (
            <>
              <ListSubheader sx={{ lineHeight: '32px', fontWeight: 600, color: 'text.primary' }}>Tienda</ListSubheader>
              {item(shop)}
            </>
          )}
          <ListSubheader sx={{ lineHeight: '32px', fontWeight: 600, color: 'text.primary' }}>Todas</ListSubheader>
          {matches.filter((c) => c.code !== shopCurrency).map(item)}
          {!matches.length && (
            <Typography variant="body2" sx={{ color: 'text.secondary', px: 2, py: 1 }}>
              No hay monedas con “{term.trim()}”
            </Typography>
          )}
        </List>
      </Popover>
    </>
  );
}
