'use client';

import EmojiEmotionsOutlinedIcon from '@mui/icons-material/EmojiEmotionsOutlined';
import EmojiFoodBeverageOutlinedIcon from '@mui/icons-material/EmojiFoodBeverageOutlined';
import EmojiNatureOutlinedIcon from '@mui/icons-material/EmojiNatureOutlined';
import EmojiObjectsOutlinedIcon from '@mui/icons-material/EmojiObjectsOutlined';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import FlagOutlinedIcon from '@mui/icons-material/FlagOutlined';
import FlightOutlinedIcon from '@mui/icons-material/FlightOutlined';
import SearchIcon from '@mui/icons-material/Search';
import SportsBasketballOutlinedIcon from '@mui/icons-material/SportsBasketballOutlined';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';

/** [grupo de Unicode, emoji, nombre, etiquetas] en español. Generado por scripts/generate-emoji.mjs. */
type EmojiRow = [number, string, string, string];

/** Categorías como en Shopify (Unicode separa "emoticonos" de "personas": aquí van juntas). */
const CATEGORIES: { label: string; groups: number[]; icon: ReactNode }[] = [
  { label: 'Emoticonos y personas', groups: [0, 1], icon: <EmojiEmotionsOutlinedIcon fontSize="small" /> },
  { label: 'Animales y naturaleza', groups: [3], icon: <EmojiNatureOutlinedIcon fontSize="small" /> },
  { label: 'Comida y bebida', groups: [4], icon: <EmojiFoodBeverageOutlinedIcon fontSize="small" /> },
  { label: 'Actividades', groups: [6], icon: <SportsBasketballOutlinedIcon fontSize="small" /> },
  { label: 'Viajes y lugares', groups: [5], icon: <FlightOutlinedIcon fontSize="small" /> },
  { label: 'Objetos', groups: [7], icon: <EmojiObjectsOutlinedIcon fontSize="small" /> },
  { label: 'Símbolos', groups: [8], icon: <FavoriteBorderIcon fontSize="small" /> },
  { label: 'Banderas', groups: [9], icon: <FlagOutlinedIcon fontSize="small" /> },
];

// La lista (~100 KB) se descarga la primera vez que se abre el selector, no con la página.
let cache: EmojiRow[] | null = null;
const loadEmojis = async (): Promise<EmojiRow[]> => (cache ??= (await import('../emoji-es.json')).default as EmojiRow[]);

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

type Props = { onPick: (emoji: string) => void };

export default function EmojiPicker({ onPick }: Props) {
  const [emojis, setEmojis] = useState<EmojiRow[] | null>(cache);
  const [q, setQ] = useState('');
  const sections = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    if (!emojis) void loadEmojis().then(setEmojis);
  }, [emojis]);

  const found = useMemo(() => {
    const term = normalize(q.trim());
    if (!emojis || !term) return null;
    return emojis.filter((e) => normalize(`${e[2]} ${e[3]}`).includes(term));
  }, [emojis, q]);

  const grid = (rows: EmojiRow[]) => (
    <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)' }}>
      {rows.map(([, emoji, name]) => (
        <ButtonBase
          key={emoji}
          title={name}
          aria-label={name}
          onClick={() => onPick(emoji)}
          sx={{ fontSize: 22, lineHeight: 1, height: 36, borderRadius: 1.5, '&:hover, &.Mui-focusVisible': { bgcolor: 'action.hover' } }}
        >
          {emoji}
        </ButtonBase>
      ))}
    </Box>
  );

  return (
    <Box sx={{ width: 320, p: 1.5 }}>
      <TextField
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Buscar"
        size="small"
        fullWidth
        autoFocus
        slotProps={{
          htmlInput: { 'aria-label': 'Buscar emoji' },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
          },
        }}
      />
      {!found && (
        <Stack direction="row" sx={{ justifyContent: 'space-between', mt: 1 }}>
          {CATEGORIES.map((c, i) => (
            <Tooltip key={c.label} title={c.label}>
              <IconButton
                size="small"
                aria-label={c.label}
                disabled={!emojis}
                onClick={() => sections.current[i]?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
              >
                {c.icon}
              </IconButton>
            </Tooltip>
          ))}
        </Stack>
      )}
      <Box sx={{ height: 260, overflowY: 'auto', mt: 1, position: 'relative' }}>
        {!emojis ? (
          <Stack sx={{ alignItems: 'center', justifyContent: 'center', height: '100%' }}>
            <CircularProgress size={24} />
          </Stack>
        ) : found ? (
          found.length ? (
            grid(found)
          ) : (
            <Typography variant="body2" sx={{ color: 'text.secondary', textAlign: 'center', mt: 4 }}>
              Sin resultados
            </Typography>
          )
        ) : (
          CATEGORIES.map((c, i) => (
            <Box
              key={c.label}
              ref={(el: HTMLDivElement | null) => {
                sections.current[i] = el;
              }}
            >
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', px: 0.5, py: 0.5 }}>
                {c.label}
              </Typography>
              {grid(emojis.filter((e) => c.groups.includes(e[0])))}
            </Box>
          ))
        )}
      </Box>
    </Box>
  );
}
