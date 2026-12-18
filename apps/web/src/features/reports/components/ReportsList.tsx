'use client';

import { REPORT_CATEGORY_LABELS, type ReportListItem } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import PushPinIcon from '@mui/icons-material/PushPin';
import PushPinOutlinedIcon from '@mui/icons-material/PushPinOutlined';
import SearchIcon from '@mui/icons-material/Search';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TableSortLabel from '@mui/material/TableSortLabel';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { pinReport } from '../api/reports.api';

type SortKey = 'name' | 'category' | 'lastViewedAt' | 'createdBy';
type Sort = { key: SortKey; dir: 'asc' | 'desc' };

const SORTS: { key: SortKey; dir: 'asc' | 'desc'; label: string }[] = [
  { key: 'lastViewedAt', dir: 'desc', label: 'Última consulta' },
  { key: 'name', dir: 'asc', label: 'Nombre (A–Z)' },
  { key: 'name', dir: 'desc', label: 'Nombre (Z–A)' },
  { key: 'category', dir: 'asc', label: 'Categoría' },
  { key: 'createdBy', dir: 'asc', label: 'Creado por' },
];

/** Sin acentos ni mayúsculas, para buscar "sesion" y encontrar "Sesiones". */
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** "hace 5 min", "ayer", "12 dic 2026"… (solo en el navegador: depende de la hora local). */
function relative(iso: string): string {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (diff < 60) return 'ahora';
  if (diff < 3600) return rtf.format(-Math.floor(diff / 60), 'minute');
  if (diff < 86_400) return rtf.format(-Math.floor(diff / 3600), 'hour');
  if (diff < 7 * 86_400) return rtf.format(-Math.floor(diff / 86_400), 'day');
  return new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)).replace(/\./g, '').replace(/ de /g, ' ');
}

function compare(a: ReportListItem, b: ReportListItem, sort: Sort): number {
  const dir = sort.dir === 'asc' ? 1 : -1;
  if (sort.key === 'lastViewedAt') {
    // Los no consultados van al final (en el orden del catálogo, como en Shopify).
    if (!a.lastViewedAt || !b.lastViewedAt) return a.lastViewedAt ? -1 : b.lastViewedAt ? 1 : 0;
    return a.lastViewedAt.localeCompare(b.lastViewedAt) * dir;
  }
  const value = (r: ReportListItem) => (sort.key === 'category' ? REPORT_CATEGORY_LABELS[r.category] : sort.key === 'createdBy' ? r.createdBy : r.name);
  return value(a).localeCompare(value(b), 'es') * dir || a.name.localeCompare(b.name, 'es');
}

/** Informes, como en Shopify: buscar, ordenar, fijar y abrir; "Exploración" para escribir una consulta propia. */
export default function ReportsList({ initial, basePath, tenant }: { initial: ReportListItem[]; basePath: string; tenant: string }) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  const [items, setItems] = useState(initial);
  // Next conserva la página al volver atrás: si el servidor manda la lista otra vez (ej. "Última consulta"), se usa esa.
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    setItems(initial);
  }
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>({ key: 'lastViewedAt', dir: 'desc' });
  const [sortMenu, setSortMenu] = useState<HTMLElement | null>(null);

  const rows = useMemo(() => {
    const needle = fold(q.trim());
    const found = needle ? items.filter((r) => fold(`${r.name} ${REPORT_CATEGORY_LABELS[r.category]} ${r.createdBy}`).includes(needle)) : items;
    // Fijados siempre arriba.
    return [...found].sort((a, b) => Number(b.pinned) - Number(a.pinned) || compare(a, b, sort));
  }, [items, q, sort]);

  const href = (r: ReportListItem) => `${basePath}/${r.href ?? `reports/list/${r.key}`}`;

  const togglePin = async (r: ReportListItem) => {
    const pinned = !r.pinned;
    setItems((list) => list.map((x) => (x.key === r.key ? { ...x, pinned } : x)));
    try {
      await pinReport(tenant, r.key, pinned);
    } catch (error) {
      setItems((list) => list.map((x) => (x.key === r.key ? { ...x, pinned: !pinned } : x)));
      notify(error instanceof ApiError ? error.message : 'No se pudo fijar el informe', 'error');
    }
  };

  const header = (key: SortKey, label: string, defaultDir: 'asc' | 'desc' = 'asc') => (
    <TableSortLabel
      active={sort.key === key}
      direction={sort.key === key ? sort.dir : defaultDir}
      onClick={() => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defaultDir }))}
    >
      {label}
    </TableSortLabel>
  );

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <DescriptionOutlinedIcon sx={{ color: 'text.secondary' }} />
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            Informes
          </Typography>
        </Stack>
        <Button variant="contained" startIcon={<AddIcon />} component={Link} href={`${basePath}/reports/list/new`}>
          Exploración
        </Button>
      </Stack>

      <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
        <Stack direction="row" spacing={1} sx={{ p: 1.5, alignItems: 'center' }}>
          <TextField
            size="small"
            fullWidth
            placeholder="Buscar informes"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            slotProps={{
              htmlInput: { 'aria-label': 'Buscar informes' },
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              },
            }}
          />
          <Tooltip title="Ordenar">
            <IconButton aria-label="Ordenar" onClick={(e) => setSortMenu(e.currentTarget)}>
              <SwapVertIcon />
            </IconButton>
          </Tooltip>
          <Menu anchorEl={sortMenu} open={!!sortMenu} onClose={() => setSortMenu(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
            {SORTS.map((s) => (
              <MenuItem
                key={`${s.key}-${s.dir}`}
                selected={sort.key === s.key && sort.dir === s.dir}
                onClick={() => {
                  setSort({ key: s.key, dir: s.dir });
                  setSortMenu(null);
                }}
              >
                <ListItemText primary={s.label} />
              </MenuItem>
            ))}
          </Menu>
        </Stack>

        <TableContainer>
          <Table size="small" aria-label="Informes" sx={{ '& td, & th': { py: 1 } }}>
            <TableHead>
              <TableRow sx={{ bgcolor: 'action.hover' }}>
                <TableCell>{header('name', 'Nombre')}</TableCell>
                <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{header('category', 'Categoría')}</TableCell>
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{header('lastViewedAt', 'Última consulta', 'desc')}</TableCell>
                <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{header('createdBy', 'Creado por')}</TableCell>
                <TableCell padding="checkbox" />
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.key} hover sx={{ cursor: 'pointer' }} onClick={() => router.push(href(r))}>
                  <TableCell>
                    {/* Enlace real (abrir en otra pestaña, accesible con teclado); la fila entera también abre. */}
                    <Box component={Link} href={href(r)} onClick={(e) => e.stopPropagation()} sx={{ color: 'text.primary', textDecoration: 'none', '&:hover': { textDecoration: 'underline' } }}>
                      {r.name}
                    </Box>
                    <Typography variant="caption" component="div" sx={{ color: 'text.secondary', display: { sm: 'none' } }}>
                      {REPORT_CATEGORY_LABELS[r.category]}
                    </Typography>
                  </TableCell>
                  <TableCell sx={{ display: { xs: 'none', sm: 'table-cell' } }}>{REPORT_CATEGORY_LABELS[r.category]}</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' }, color: 'text.secondary' }}>{r.lastViewedAt && hydrated ? relative(r.lastViewedAt) : ''}</TableCell>
                  <TableCell sx={{ display: { xs: 'none', md: 'table-cell' } }}>{r.createdBy}</TableCell>
                  <TableCell padding="checkbox" onClick={(e) => e.stopPropagation()}>
                    <Tooltip title={r.pinned ? 'Desfijar' : 'Fijar arriba'}>
                      <IconButton size="small" aria-label={`${r.pinned ? 'Desfijar' : 'Fijar'} ${r.name}`} aria-pressed={r.pinned} onClick={() => void togglePin(r)}>
                        {r.pinned ? <PushPinIcon fontSize="small" /> : <PushPinOutlinedIcon fontSize="small" />}
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
              {!rows.length && (
                <TableRow>
                  <TableCell colSpan={5} sx={{ py: 6, textAlign: 'center', color: 'text.secondary' }}>
                    No hay informes que coincidan con “{q.trim()}”.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Paper>
    </Stack>
  );
}
