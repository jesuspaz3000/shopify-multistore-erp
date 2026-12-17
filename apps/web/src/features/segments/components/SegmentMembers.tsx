'use client';

import type { SegmentPreviewResponse } from '@erp/contracts';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import LinearProgress from '@mui/material/LinearProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TablePagination from '@mui/material/TablePagination';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import TextLink from '@/components/ui/TextLink';
import { EMAIL_MARKETING_LABELS, locationText, moneyText } from '@/features/customers/customer-labels';

type Props = {
  /** /{tenant}/{shop}/customers */
  customersPath: string;
  result: SegmentPreviewResponse | null;
  loading: boolean;
  onPage: (page: number) => void;
};

/** Clientes que cumplen el segmento (las columnas del SHOW de Shopify). */
export default function SegmentMembers({ customersPath, result, loading, onPage }: Props) {
  const items = result?.items ?? [];
  const count = result?.stats?.count ?? 0;

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
      <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="subtitle2" component="h2">
          Clientes
        </Typography>
      </Box>
      {loading && <LinearProgress />}
      {items.length === 0 ? (
        <Stack spacing={1} sx={{ alignItems: 'center', textAlign: 'center', py: 8, px: 2 }}>
          <SearchIcon sx={{ color: 'text.secondary' }} />
          <Typography variant="subtitle1" component="p" sx={{ fontWeight: 600 }}>
            {result?.stats ? 'No hay clientes que coincidan con estos criterios del segmento' : result ? 'Solo Shopify puede contar estos clientes' : 'Ejecuta la consulta para ver los clientes'}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary', maxWidth: 520 }}>
            {result?.stats
              ? 'Intenta editar el segmento para ver los clientes que coinciden'
              : (result?.message ?? 'Escribe una condición y presiona Ejecutar (o Ctrl + Enter).')}
          </Typography>
        </Stack>
      ) : (
        <>
          <TableContainer>
            <Table size="small" aria-label="Clientes del segmento">
              <TableHead>
                <TableRow>
                  <TableCell>Nombre del cliente</TableCell>
                  <TableCell>Nota</TableCell>
                  <TableCell>Suscripción por email</TableCell>
                  <TableCell>Ubicación</TableCell>
                  <TableCell align="right">Pedidos</TableCell>
                  <TableCell align="right">Importe gastado</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((c) => {
                  const l = EMAIL_MARKETING_LABELS[c.emailMarketingState ?? 'NOT_SUBSCRIBED'];
                  return (
                    <TableRow key={c.id} hover>
                      <TableCell sx={{ minWidth: 180 }}>
                        <TextLink href={`${customersPath}/${c.id}`} variant="body2" sx={{ fontWeight: 500 }}>
                          {c.displayName}
                        </TextLink>
                      </TableCell>
                      <TableCell sx={{ maxWidth: 260 }}>
                        <Typography variant="body2" noWrap sx={{ color: c.note ? 'text.primary' : 'text.disabled' }}>
                          {c.note ?? '—'}
                        </Typography>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        <Chip size="small" label={l.label} color={l.color} variant={c.emailMarketingState === 'SUBSCRIBED' ? 'filled' : 'outlined'} />
                      </TableCell>
                      <TableCell sx={{ minWidth: 140 }}>{locationText(c) || '—'}</TableCell>
                      <TableCell align="right">{c.numberOfOrders}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {moneyText(c.amountSpent, c.currency)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
          <TablePagination
            component="div"
            count={count}
            page={(result?.page ?? 1) - 1}
            rowsPerPage={result?.pageSize ?? 50}
            rowsPerPageOptions={[result?.pageSize ?? 50]}
            onPageChange={(_, p) => onPage(p + 1)}
            labelDisplayedRows={({ from, to, count: n }) => `${from}–${to} de ${n}`}
          />
        </>
      )}
    </Paper>
  );
}
