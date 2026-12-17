'use client';

import { ATTRIBUTION_MODEL_LABELS, ATTRIBUTION_MODELS, type AttributionModel, GROWTH_RANGE_LABELS, GROWTH_RANGES, type GrowthRange } from '@erp/contracts';
import CalendarTodayOutlinedIcon from '@mui/icons-material/CalendarTodayOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import Button from '@mui/material/Button';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState, useTransition } from 'react';

type Props = { range: GrowthRange; model?: AttributionModel; showModel?: boolean };

/** Periodo ("Últimos 30 días") y, en Atribución, el modelo de atribución. Cambian la URL: la página se vuelve a leer. */
export default function GrowthControls({ range, model, showModel }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [rangeMenu, setRangeMenu] = useState<HTMLElement | null>(null);
  const [modelMenu, setModelMenu] = useState<HTMLElement | null>(null);

  const go = (key: 'range' | 'model', value: string) => {
    setRangeMenu(null);
    setModelMenu(null);
    const params = new URLSearchParams(search.toString());
    params.set(key, value);
    startTransition(() => router.push(`${pathname}?${params.toString()}`, { scroll: false }));
  };

  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
      <Button
        size="small"
        variant="outlined"
        color="inherit"
        startIcon={<CalendarTodayOutlinedIcon fontSize="small" />}
        endIcon={<ExpandMoreIcon />}
        loading={pending && !modelMenu}
        loadingPosition="start"
        onClick={(e) => setRangeMenu(e.currentTarget)}
        aria-label={`Periodo: ${GROWTH_RANGE_LABELS[range]}`}
      >
        {GROWTH_RANGE_LABELS[range]}
      </Button>
      <Menu anchorEl={rangeMenu} open={!!rangeMenu} onClose={() => setRangeMenu(null)}>
        {GROWTH_RANGES.map((r) => (
          <MenuItem key={r} selected={r === range} onClick={() => go('range', r)}>
            {GROWTH_RANGE_LABELS[r]}
          </MenuItem>
        ))}
      </Menu>

      {showModel && model && (
        <>
          <Button size="small" variant="outlined" color="inherit" endIcon={<ExpandMoreIcon />} onClick={(e) => setModelMenu(e.currentTarget)} aria-label={`Modelo de atribución: ${ATTRIBUTION_MODEL_LABELS[model].label}`}>
            {ATTRIBUTION_MODEL_LABELS[model].label}
          </Button>
          <Menu anchorEl={modelMenu} open={!!modelMenu} onClose={() => setModelMenu(null)} slotProps={{ paper: { sx: { maxWidth: 360 } } }}>
            {ATTRIBUTION_MODELS.map((m) => (
              <MenuItem key={m} selected={m === model} onClick={() => go('model', m)} sx={{ whiteSpace: 'normal' }}>
                <ListItemText primary={ATTRIBUTION_MODEL_LABELS[m].label} secondary={ATTRIBUTION_MODEL_LABELS[m].help} />
              </MenuItem>
            ))}
          </Menu>
        </>
      )}
    </Stack>
  );
}
