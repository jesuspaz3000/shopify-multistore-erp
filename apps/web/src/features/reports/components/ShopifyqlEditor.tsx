'use client';

import { REPORT_QUERY_MAX } from '@erp/contracts';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import HelpOutlineIcon from '@mui/icons-material/HelpOutlineOutlined';
import KeyboardOutlinedIcon from '@mui/icons-material/KeyboardOutlined';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RedoIcon from '@mui/icons-material/Redo';
import UndoIcon from '@mui/icons-material/Undo';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import type { Theme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { Fragment, useRef, useState } from 'react';

// ---------- historial (deshacer / rehacer), también de los cambios hechos desde Controles ----------

type History = { past: string[]; present: string; future: string[]; at: number; typing: boolean };

export function useQueryHistory(initial: string) {
  const [h, setH] = useState<History>({ past: [], present: initial, future: [], at: 0, typing: false });
  /** typing: las teclas seguidas (menos de 1 s) se deshacen juntas. */
  const set = (value: string, typing = false) =>
    setH((s) => {
      if (value === s.present) return s;
      const now = Date.now();
      const merge = typing && s.typing && now - s.at < 1000;
      return { past: merge ? s.past : [...s.past, s.present].slice(-100), present: value, future: [], at: now, typing };
    });
  const undo = () => setH((s) => (s.past.length ? { past: s.past.slice(0, -1), present: s.past.at(-1)!, future: [s.present, ...s.future], at: 0, typing: false } : s));
  const redo = () => setH((s) => (s.future.length ? { past: [...s.past, s.present], present: s.future[0]!, future: s.future.slice(1), at: 0, typing: false } : s));
  const reset = (value: string) => setH({ past: [], present: value, future: [], at: 0, typing: false });
  return { value: h.present, set, undo, redo, reset, canUndo: h.past.length > 0, canRedo: h.future.length > 0 };
}

// ---------- colores ----------

const KEYWORDS = new Set(
  'FROM SHOW WHERE GROUP BY TIMESERIES WITH HAVING SINCE UNTIL DURING COMPARE TO ORDER LIMIT VISUALIZE TYPE AND OR NOT IN AS ASC DESC TOTALS PERCENT_CHANGE ANNOTATE ALL LIKE CONTAINS STARTS ENDS IS NULL TRUE FALSE OFFSET'.split(' '),
);
const TOKEN = /('(?:\\.|[^'\\])*'?)|(-?\b\d+(?:\.\d+)?(?:[a-z]{1,3})?\b(?:-\d{2}-\d{2})?)|([A-Za-z_][A-Za-z0-9_]*)(?=\s*\()|([A-Za-z_][A-Za-z0-9_]*)|([\s\S])/g;

function highlight(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let prevWord = '';
  let plain = '';
  const flush = () => {
    if (plain) out.push(plain);
    plain = '';
  };
  for (const m of text.matchAll(TOKEN)) {
    const [all, str, num, fn, word] = m;
    let cls: string | null = null;
    if (str) cls = 's';
    else if (num) cls = 'n';
    else if (fn) cls = 'f';
    else if (word) {
      if (KEYWORDS.has(word.toUpperCase())) cls = 'k';
      else if (prevWord === 'TYPE') cls = 't';
      prevWord = word.toUpperCase();
    }
    if (!cls) {
      plain += all;
      continue;
    }
    flush();
    out.push(
      <span key={m.index} className={`q-${cls}`}>
        {all}
      </span>,
    );
  }
  flush();
  return out;
}

const tokenColors = (theme: Theme) => ({
  '& .q-k': { color: '#1f5fbf', ...theme.applyStyles('dark', { color: '#82aaff' }) },
  '& .q-s': { color: '#1a7f37', ...theme.applyStyles('dark', { color: '#8ddb8c' }) },
  '& .q-n': { color: '#a24e00', ...theme.applyStyles('dark', { color: '#f0a35e' }) },
  '& .q-f': { color: '#0b7a75', ...theme.applyStyles('dark', { color: '#5fd3c8' }) },
  '& .q-t': { color: '#c2185b', ...theme.applyStyles('dark', { color: '#f48fb1' }) },
});

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const LINE = 20;
const PAD = 8;

const SHORTCUTS: [string, string][] = [
  ['Ctrl + Enter', 'Ejecutar la consulta'],
  ['Ctrl + Z', 'Deshacer'],
  ['Ctrl + Shift + Z · Ctrl + Y', 'Rehacer'],
];

type Props = {
  history: ReturnType<typeof useQueryHistory>;
  onRun: () => void;
  running: boolean;
  /** ok: la última ejecución funcionó; error: falló; null: aún no se ejecutó. */
  status: 'ok' | 'error' | null;
  /** "Sesiones + 1 métrica" */
  summary: string;
};

/** Editor de ShopifyQL como el de Shopify: números de línea, colores, deshacer/rehacer y Ctrl+Enter para ejecutar. */
export default function ShopifyqlEditor({ history, onRun, running, status, summary }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [keysAnchor, setKeysAnchor] = useState<HTMLElement | null>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const { value } = history;
  const lines = value.split('\n').length;
  const canRun = !!value.trim() && !running;

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const key = e.key.toLowerCase();
    if (key === 'enter') {
      e.preventDefault();
      if (canRun) onRun();
    } else if (key === 'z' && !e.shiftKey) {
      e.preventDefault();
      history.undo();
    } else if ((key === 'z' && e.shiftKey) || key === 'y') {
      e.preventDefault();
      history.redo();
    }
  };

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }} component="section" aria-label="Editor de consulta">
      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', px: 1.5, py: 0.75 }}>
        <Box
          component="span"
          role="img"
          aria-label={status === 'error' ? 'La consulta tiene errores' : status === 'ok' ? 'Consulta correcta' : 'Consulta sin ejecutar'}
          sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, bgcolor: status === 'error' ? 'error.main' : status === 'ok' ? 'success.main' : 'action.disabled' }}
        />
        <Typography variant="body2" noWrap sx={{ flex: 1, minWidth: 0, pl: 0.5 }}>
          {summary}
        </Typography>
        <Tooltip title="Atajos de teclado">
          <IconButton size="small" aria-label="Atajos de teclado" onClick={(e) => setKeysAnchor(e.currentTarget)} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
            <KeyboardOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="Referencia de ShopifyQL">
          <IconButton size="small" aria-label="Referencia de ShopifyQL" href="https://shopify.dev/docs/api/shopifyql" target="_blank" rel="noreferrer" sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
            <HelpOutlineIcon fontSize="small" />
          </IconButton>
        </Tooltip>
        <Tooltip title="Deshacer">
          <span>
            <IconButton size="small" aria-label="Deshacer" onClick={history.undo} disabled={!history.canUndo}>
              <UndoIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Rehacer">
          <span>
            <IconButton size="small" aria-label="Rehacer" onClick={history.redo} disabled={!history.canRedo}>
              <RedoIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
        <Button size="small" variant="outlined" color="inherit" startIcon={<PlayArrowIcon />} onClick={onRun} disabled={!value.trim()} loading={running} loadingPosition="start" sx={{ ml: 0.5 }}>
          Ejecutar
        </Button>
        <Tooltip title={collapsed ? 'Mostrar la consulta' : 'Ocultar la consulta'}>
          <IconButton size="small" aria-label={collapsed ? 'Mostrar la consulta' : 'Ocultar la consulta'} aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
            {collapsed ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}
          </IconButton>
        </Tooltip>
      </Stack>
      <Popover open={!!keysAnchor} anchorEl={keysAnchor} onClose={() => setKeysAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box component="dl" sx={{ m: 0, p: 2, display: 'grid', gridTemplateColumns: 'auto auto', columnGap: 3, rowGap: 1 }}>
          {SHORTCUTS.map(([k, label]) => (
            <Fragment key={k}>
              <Typography component="dt" variant="body2" sx={{ fontFamily: MONO, fontSize: 12 }}>
                {k}
              </Typography>
              <Typography component="dd" variant="body2" sx={{ m: 0, color: 'text.secondary' }}>
                {label}
              </Typography>
            </Fragment>
          ))}
        </Box>
      </Popover>

      {!collapsed && (
        <Box sx={(theme) => ({ display: 'flex', borderTop: 1, borderColor: 'divider', fontFamily: MONO, fontSize: 13, lineHeight: `${LINE}px`, letterSpacing: 0, ...tokenColors(theme) })}>
          <Box aria-hidden sx={{ py: `${PAD}px`, pl: 1.5, pr: 1, textAlign: 'right', color: 'text.disabled', userSelect: 'none', minWidth: 40, bgcolor: 'action.hover' }}>
            {Array.from({ length: lines }, (_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </Box>
          <Box sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
            <Box
              component="pre"
              ref={preRef}
              aria-hidden
              sx={{ position: 'absolute', inset: 0, m: 0, py: `${PAD}px`, px: 1.5, whiteSpace: 'pre', overflow: 'hidden', pointerEvents: 'none', font: 'inherit' }}
            >
              {highlight(value)}
              {'\n'}
            </Box>
            <Box
              component="textarea"
              aria-label="Consulta ShopifyQL"
              value={value}
              maxLength={REPORT_QUERY_MAX}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              wrap="off"
              placeholder="FROM sales SHOW total_sales TIMESERIES day SINCE startOfDay(-30d) UNTIL today"
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => history.set(e.target.value, true)}
              onKeyDown={onKeyDown}
              onScroll={(e: React.UIEvent<HTMLTextAreaElement>) => {
                if (preRef.current) preRef.current.scrollLeft = e.currentTarget.scrollLeft;
              }}
              sx={(theme) => ({
                display: 'block',
                width: '100%',
                height: lines * LINE + PAD * 2 + 12,
                m: 0,
                py: `${PAD}px`,
                px: 1.5,
                border: 0,
                outline: 0,
                resize: 'none',
                bgcolor: 'transparent',
                color: 'transparent',
                caretColor: (theme.vars ?? theme).palette.text.primary,
                whiteSpace: 'pre',
                overflowX: 'auto',
                overflowY: 'hidden',
                font: 'inherit',
                '&::placeholder': { color: 'text.disabled' },
                '&::selection': { bgcolor: 'action.selected', color: 'transparent' },
              })}
            />
          </Box>
        </Box>
      )}
    </Paper>
  );
}
