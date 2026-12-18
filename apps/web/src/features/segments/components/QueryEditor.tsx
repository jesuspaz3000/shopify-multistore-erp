'use client';

import { type SegmentTokenType, segmentTokens } from '@erp/contracts';
import Box from '@mui/material/Box';
import type { Theme } from '@mui/material/styles';
import { type ReactNode, useRef } from 'react';

/** Columnas que muestra la tabla de clientes (como el SHOW de Shopify; solo informativo). */
const SHOW = 'customer_name, note, email_subscription_status, location, number_of_orders, amount_spent';

const LINE = 20;
/** Colores por tipo de palabra: variables CSS con un valor para claro y otro para oscuro (contraste AA en ambos). */
const PALETTE = {
  keyword: ['#1f5bb5', '#82aaff'],
  attribute: ['#00796b', '#5fd4c4'],
  value: ['#b04a00', '#f78c6c'],
  string: ['#2e7d32', '#c3e88d'],
} as const;
const vars = (t: Theme) => ({
  ...Object.fromEntries(Object.entries(PALETTE).map(([k, [light]]) => [`--seg-${k}`, light])),
  ...t.applyStyles('dark', Object.fromEntries(Object.entries(PALETTE).map(([k, [, dark]]) => [`--seg-${k}`, dark]))),
});
// Cadenas de sx: "text.primary"/"error.main" usan la paleta del tema activo (claro u oscuro).
const COLORS: Partial<Record<SegmentTokenType, string>> = {
  keyword: 'var(--seg-keyword)',
  attribute: 'var(--seg-attribute)',
  number: 'var(--seg-value)',
  date: 'var(--seg-value)',
  string: 'var(--seg-string)',
  operator: 'text.primary',
  paren: 'text.primary',
  comma: 'text.primary',
  unknown: 'error.main',
  word: 'error.main',
};

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Ctrl/Cmd + Enter. */
  onRun: () => void;
  /** Parte del texto con error (se subraya). */
  error: { start: number; end: number } | null;
  readOnly?: boolean;
};

/** Colorea la condición y subraya el error (el textarea transparente va encima, con el mismo tipo de letra). */
function highlight(text: string, error: Props['error']): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  const plain = (end: number) => {
    if (end > at) out.push(text.slice(at, end));
    at = end;
  };
  for (const t of segmentTokens(text)) {
    plain(t.start);
    const wrong = error && t.start < Math.max(error.end, error.start + 1) && t.end > error.start;
    out.push(
      <Box
        key={t.start}
        component="span"
        sx={{
          color: COLORS[t.type],
          ...(wrong ? { textDecoration: 'underline wavy', textDecorationColor: (th: Theme) => (th.vars ?? th).palette.error.main, textUnderlineOffset: 3 } : {}),
        }}
      >
        {t.text}
      </Box>,
    );
    at = t.end;
  }
  plain(text.length);
  return out;
}

/** Editor de la condición del segmento, como el de Shopify: FROM / SHOW fijos y el WHERE editable. */
export default function QueryEditor({ value, onChange, onRun, error, readOnly }: Props) {
  const area = useRef<HTMLTextAreaElement>(null);
  const lines = Math.max(1, value.split('\n').length);
  const total = 2 + lines + 1;

  return (
    <Box
      onClick={() => area.current?.focus()}
      sx={[{ display: 'flex', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 13, lineHeight: `${LINE}px`, letterSpacing: 0, cursor: 'text', color: 'text.primary' }, vars]}
    >
      <Box aria-hidden sx={{ color: 'text.disabled', textAlign: 'right', pr: 2, userSelect: 'none', minWidth: 28 }}>
        {Array.from({ length: total }, (_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0, overflowX: 'auto', whiteSpace: 'pre' }}>
        <Box sx={{ color: 'text.secondary' }}>FROM customers</Box>
        <Box sx={{ color: 'text.secondary' }}>SHOW {SHOW}</Box>
        <Box sx={{ display: 'flex' }}>
          <Box component="span" sx={{ color: COLORS.keyword }}>
            WHERE{' '}
          </Box>
          <Box sx={{ position: 'relative', flex: 1, minWidth: 'max-content' }}>
            <Box component="pre" aria-hidden sx={{ m: 0, font: 'inherit', minHeight: LINE, pr: 2 }}>
              {value ? highlight(value, error) : <Box component="span" sx={{ color: 'text.disabled' }}>number_of_orders &gt;= 1</Box>}
              {'\n'}
            </Box>
            <Box
              component="textarea"
              ref={area}
              value={value}
              readOnly={readOnly}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-label="Condición del segmento"
              wrap="off"
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
              onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  onRun();
                }
              }}
              sx={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                m: 0,
                p: 0,
                border: 0,
                outline: 0,
                resize: 'none',
                overflow: 'hidden',
                background: 'transparent',
                color: 'transparent',
                // Variable CSS del tema: cambia con claro/oscuro (palette.* sería siempre el del tema claro).
                caretColor: (t: Theme) => (t.vars ?? t).palette.text.primary,
                font: 'inherit',
                lineHeight: 'inherit',
                whiteSpace: 'pre',
                '&::selection': { bgcolor: 'action.selected', color: 'transparent' },
              }}
            />
          </Box>
        </Box>
        <Box sx={{ color: 'text.secondary' }}>ORDER BY updated_at DESC</Box>
      </Box>
    </Box>
  );
}
