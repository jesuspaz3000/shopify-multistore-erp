'use client';

import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PaletteOutlinedIcon from '@mui/icons-material/PaletteOutlined';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useColorScheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import SectionCard from './SectionCard';

type Mode = 'light' | 'dark' | 'system';

/** Colores de una miniatura de la interfaz (fondo, menú lateral, tarjeta, acento). */
const LIGHT = { bg: '#F5F6FA', side: '#FFFFFF', card: '#FFFFFF', line: '#E2E8F0', accent: '#4F46E5' };
const DARK = { bg: '#0B0D12', side: '#0E1117', card: '#12151C', line: '#262B36', accent: '#818CF8' };

function Preview({ colors }: { colors: typeof LIGHT }) {
  return (
    <Box sx={{ display: 'flex', height: '100%', bgcolor: colors.bg }}>
      <Box sx={{ width: '28%', bgcolor: colors.side, borderRight: `1px solid ${colors.line}`, p: 0.75, display: 'grid', gap: 0.5, alignContent: 'start' }}>
        <Box sx={{ height: 6, borderRadius: 1, bgcolor: colors.accent }} />
        <Box sx={{ height: 4, borderRadius: 1, bgcolor: colors.line }} />
        <Box sx={{ height: 4, borderRadius: 1, bgcolor: colors.line }} />
      </Box>
      <Box sx={{ flex: 1, p: 0.75, display: 'grid', gap: 0.5, alignContent: 'start' }}>
        <Box sx={{ height: 14, borderRadius: 1, bgcolor: colors.card, border: `1px solid ${colors.line}` }} />
        <Box sx={{ height: 14, borderRadius: 1, bgcolor: colors.card, border: `1px solid ${colors.line}` }} />
      </Box>
    </Box>
  );
}

const OPTIONS: { value: Mode; label: string; preview: React.ReactNode }[] = [
  { value: 'light', label: 'Claro', preview: <Preview colors={LIGHT} /> },
  { value: 'dark', label: 'Oscuro', preview: <Preview colors={DARK} /> },
  {
    value: 'system',
    label: 'Sistema',
    // Mitad clara y mitad oscura, cortadas en diagonal.
    preview: (
      <Box sx={{ position: 'relative', height: '100%' }}>
        <Preview colors={LIGHT} />
        <Box sx={{ position: 'absolute', inset: 0, clipPath: 'polygon(62% 0, 100% 0, 100% 100%, 38% 100%)' }}>
          <Preview colors={DARK} />
        </Box>
      </Box>
    ),
  },
];

/** Tema de la interfaz: claro, oscuro o el del sistema operativo. Se guarda en este navegador. */
export default function AppearanceCard() {
  const { mode, setMode } = useColorScheme();

  return (
    <SectionCard icon={<PaletteOutlinedIcon fontSize="small" />} title="Apariencia" description="Se guarda en este navegador.">
      <Box role="radiogroup" aria-label="Tema" sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1.25 }}>
        {OPTIONS.map((o) => {
          const selected = mode === o.value;
          return (
            <ButtonBase
              key={o.value}
              role="radio"
              aria-checked={selected}
              onClick={() => setMode(o.value)}
              sx={{ flexDirection: 'column', alignItems: 'stretch', gap: 0.75, borderRadius: 2, textAlign: 'left' }}
            >
              <Box
                sx={{
                  position: 'relative',
                  height: 64,
                  borderRadius: 2,
                  overflow: 'hidden',
                  border: 2,
                  borderColor: selected ? 'primary.main' : 'divider',
                  transition: 'border-color 120ms',
                }}
              >
                {o.preview}
                {selected && <CheckCircleIcon sx={{ position: 'absolute', right: 4, bottom: 4, fontSize: 18, color: 'primary.main', bgcolor: 'background.paper', borderRadius: '50%' }} />}
              </Box>
              <Typography variant="caption" sx={{ fontWeight: selected ? 700 : 500, color: selected ? 'primary.main' : 'text.secondary', px: 0.25 }}>
                {o.label}
              </Typography>
            </ButtonBase>
          );
        })}
      </Box>
    </SectionCard>
  );
}
