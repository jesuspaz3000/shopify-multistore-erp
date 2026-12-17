'use client';

import { type CompanyResponse, type CompanyUpdateInput, locationSummary, paymentTermsLabel } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import BusinessCenterOutlinedIcon from '@mui/icons-material/BusinessCenterOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import ReplayIcon from '@mui/icons-material/Replay';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import TextLink from '@/components/ui/TextLink';
import { SHOPIFY_PUSH_LABELS, useRefreshWhile } from '@/features/shops/shopify-push';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { deleteCompanies, retryCompanyPush, updateCompany } from '../api/companies.api';
import { ApprovalChip, moneyText, ordersText, sinceText } from '../company-labels';
import CustomerPicker from './CustomerPicker';
import type { ContactOption } from './location-form-state';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers/companies */
  listPath: string;
  /** /{tenant}/{shop}/customers */
  customersPath: string;
  company: CompanyResponse;
  canWrite: boolean;
};

type EditKind = 'company' | 'contacts' | 'note';

/** Título pequeño de la barra lateral con su lápiz de editar. */
function SideTitle({ children, onEdit, label }: { children: ReactNode; onEdit?: () => void; label?: string }) {
  return (
    <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', minHeight: 32 }}>
      <Typography variant="body2" component="h3" sx={{ fontWeight: 600 }}>
        {children}
      </Typography>
      {onEdit && (
        <Tooltip title={label}>
          <IconButton size="small" aria-label={label} onClick={onEdit}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
    </Stack>
  );
}

/** Empresa como en Shopify: pedidos y sucursales a la izquierda; datos, clientes, pago y notas a la derecha. */
export default function CompanyDetail({ tenant, listPath, customersPath, company, canWrite }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  const [now] = useState(() => Date.now());
  const companyPath = `${listPath}/${company.id}`;
  const [moreMenu, setMoreMenu] = useState<HTMLElement | null>(null);
  const [edit, setEdit] = useState<EditKind | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CompanyResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Borradores de los diálogos.
  const [name, setName] = useState('');
  const [externalId, setExternalId] = useState('');
  const [note, setNote] = useState('');
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [mainId, setMainId] = useState<number | ''>('');
  useRefreshWhile(company.shopify?.status === 'pending');

  const sync = company.shopify ? SHOPIFY_PUSH_LABELS[company.shopify.status] : null;
  const main = company.contacts.find((c) => c.isMain) ?? null;
  const only = company.locations.length === 1 ? company.locations[0] : null;

  const open = (kind: EditKind) => {
    setMoreMenu(null);
    setError(null);
    setName(company.name);
    setExternalId(company.externalId ?? '');
    setNote(company.note ?? '');
    setContacts(company.contacts.map(({ customerId, name: n }) => ({ customerId, name: n })));
    setMainId(main?.customerId ?? '');
    setEdit(kind);
  };

  const save = async () => {
    const input: CompanyUpdateInput = {
      version: company.version,
      name: name.trim(),
      externalId: externalId.trim() || null,
      note: note.trim() || null,
      contactCustomerIds: contacts.map((c) => c.customerId),
      mainContactCustomerId: mainId === '' || !contacts.some((c) => c.customerId === mainId) ? null : mainId,
    };
    if (!input.name) return setError('Escribe el nombre de la empresa');
    setBusy(true);
    setError(null);
    try {
      await updateCompany(tenant, company.id, input);
      notify('Empresa guardada');
      setEdit(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await deleteCompanies(tenant, [company.id]);
      notify('Empresa eliminada');
      setConfirmDelete(null);
      router.push(listPath);
    } catch (e) {
      notify(e instanceof ApiError ? e.message : 'No se pudo eliminar', 'error');
    } finally {
      setBusy(false);
    }
  };

  const retry = async () => {
    setBusy(true);
    try {
      await retryCompanyPush(tenant, company.id);
      router.refresh();
    } catch (e) {
      notify(e instanceof ApiError ? e.message : 'No se pudo reintentar', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    // Mismo ancho máximo que la ficha del cliente: centrada, sin estirarse en pantallas anchas.
    <Stack spacing={2} sx={{ maxWidth: 1100, mx: 'auto', width: '100%' }}>
      {/* Encabezado */}
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <LinkButton href={listPath} aria-label="Volver a empresas" variant="outlined" sx={{ minWidth: 0, px: 1, borderRadius: 2 }}>
          <ArrowBackIcon fontSize="small" />
        </LinkButton>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flex: 1 }}>
          <BusinessCenterOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
          <TextLink href={listPath} variant="body2" sx={{ color: 'text.secondary' }}>
            Empresas
          </TextLink>
        </Stack>
        {canWrite && (
          <>
            <Button variant="outlined" endIcon={<ExpandMoreIcon />} onClick={(e) => setMoreMenu(e.currentTarget)}>
              Más acciones
            </Button>
            <Menu anchorEl={moreMenu} open={!!moreMenu} onClose={() => setMoreMenu(null)}>
              <MenuItem onClick={() => open('company')}>Editar empresa</MenuItem>
              <MenuItem onClick={() => open('contacts')}>Editar clientes</MenuItem>
              <MenuItem
                sx={{ color: 'error.main' }}
                onClick={() => {
                  setMoreMenu(null);
                  setConfirmDelete(company);
                }}
              >
                Eliminar empresa
              </MenuItem>
            </Menu>
          </>
        )}
      </Stack>

      {company.shopify?.status === 'error' && (
        <Alert
          severity="error"
          action={
            canWrite && (
              <Button color="inherit" size="small" startIcon={<ReplayIcon />} disabled={busy} onClick={() => void retry()}>
                Reintentar
              </Button>
            )
          }
        >
          Shopify no aceptó los cambios: {company.shopify.message}
        </Alert>
      )}

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 8 }}>
          <Stack spacing={3}>
            <Box>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
                  {company.name}
                </Typography>
                {sync && (
                  <Tooltip title={company.shopify?.message ?? sync.help('de la empresa')}>
                    <Chip size="small" label={sync.label} color={sync.color} variant="outlined" />
                  </Tooltip>
                )}
              </Stack>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {company.customerSince && hydrated ? `Cliente desde ${sinceText(company.customerSince, now)}` : ' '}
              </Typography>
            </Box>

            <Box component="section">
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
                Pedidos
              </Typography>
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <ReceiptLongOutlinedIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                  <Typography variant="body2">
                    {ordersText(company.ordersCount)} · {moneyText(company.totalSpent, company.currency)} en total
                  </Typography>
                </Stack>
              </Paper>
            </Box>

            <Box component="section">
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                  Sucursales
                </Typography>
                {canWrite && (
                  <LinkButton href={`${companyPath}/locations/new`} size="small" variant="outlined" startIcon={<AddIcon />}>
                    Agregar sucursal
                  </LinkButton>
                )}
              </Stack>
              <Paper variant="outlined" sx={{ borderRadius: 3, overflowX: 'auto' }}>
                <Table size="small" aria-label="Sucursales">
                  <TableHead>
                    <TableRow>
                      <TableCell>Sucursal</TableCell>
                      <TableCell align="right">Clientes</TableCell>
                      <TableCell align="right">Ventas</TableCell>
                      <TableCell align="right">Pedidos</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {company.locations.map((l) => (
                      <TableRow key={l.id} hover>
                        <TableCell sx={{ minWidth: 220 }}>
                          <TextLink href={`${companyPath}/locations/${l.id}`} variant="body2" sx={{ fontWeight: 500 }}>
                            {l.name}
                          </TextLink>
                          <Typography variant="caption" component="p" sx={{ color: 'text.secondary' }}>
                            {locationSummary(l)}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">{l.contacts.length}</TableCell>
                        <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                          {moneyText(l.totalSpent, company.currency)}
                        </TableCell>
                        <TableCell align="right">{l.ordersCount}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Paper>
            </Box>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
            <Stack spacing={1.5}>
              <Box>
                <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center', minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                      {company.name}
                    </Typography>
                    <ApprovalChip approved={company.approved} />
                  </Stack>
                  {canWrite && (
                    <Tooltip title="Editar empresa">
                      <IconButton size="small" aria-label="Editar empresa" onClick={() => open('company')}>
                        <MoreHorizIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
                {company.externalId && (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {company.externalId}
                  </Typography>
                )}
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {company.shop ? `Tienda: ${company.shop.name}` : 'Solo en el ERP'}
                </Typography>
              </Box>

              <Box>
                <SideTitle onEdit={canWrite ? () => open('contacts') : undefined} label="Editar clientes">
                  Clientes
                </SideTitle>
                {company.contacts.length === 0 ? (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    Sin clientes
                  </Typography>
                ) : (
                  <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
                    {company.contacts.map((c) => (
                      <Chip
                        key={c.id}
                        icon={<BadgeOutlinedIcon />}
                        label={c.isMain ? `${c.name} (principal)` : c.name}
                        component={NextLink}
                        href={`${customersPath}/${c.customerId}`}
                        clickable
                      />
                    ))}
                  </Stack>
                )}
              </Box>

              {only && (
                <>
                  <Divider />
                  <Box>
                    <SideTitle onEdit={canWrite ? () => router.push(`${companyPath}/locations/${only.id}`) : undefined} label="Editar condiciones de pago">
                      Condiciones de pago
                    </SideTitle>
                    <Typography variant="body2">{only.paymentTermsTemplateGid ? paymentTermsLabel(only.paymentTermsTemplateGid) : 'Ninguna'}</Typography>
                  </Box>
                  <Box>
                    <SideTitle onEdit={canWrite ? () => router.push(`${companyPath}/locations/${only.id}`) : undefined} label="Editar pago">
                      Pago
                    </SideTitle>
                    <Typography variant="body2">{only.editableShippingAddress ? 'Enviar a cualquier dirección' : 'Enviar a la dirección de la sucursal'}</Typography>
                    <Typography variant="body2">{only.checkoutToDraft ? 'Enviar pedidos como borradores para revisar' : 'Enviar pedidos automáticamente'}</Typography>
                  </Box>
                </>
              )}

              <Divider />
              <Box>
                <SideTitle onEdit={canWrite ? () => open('note') : undefined} label="Editar notas">
                  Notas
                </SideTitle>
                <Typography variant="body2" sx={{ color: company.note ? 'text.primary' : 'text.secondary', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {company.note || 'Sin notas'}
                </Typography>
              </Box>
            </Stack>
          </Paper>
        </Grid>
      </Grid>

      {/* Editar: datos, clientes o notas (se guarda todo junto, con la versión de la empresa). */}
      <Dialog open={!!edit} onClose={() => !busy && setEdit(null)} fullWidth maxWidth="sm">
        <DialogTitle>{edit === 'contacts' ? 'Clientes de la empresa' : edit === 'note' ? 'Notas' : 'Editar empresa'}</DialogTitle>
        <DialogContent>
          {error && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {error}
            </Alert>
          )}
          {edit === 'company' && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <TextField label="Nombre de la empresa" value={name} onChange={(e) => setName(e.target.value)} required autoFocus fullWidth slotProps={{ htmlInput: { maxLength: 255 } }} />
              <TextField
                label="Identificación de la empresa"
                value={externalId}
                onChange={(e) => setExternalId(e.target.value)}
                fullWidth
                slotProps={{ htmlInput: { maxLength: 100 } }}
              />
            </Stack>
          )}
          {edit === 'contacts' && (
            <Stack spacing={2} sx={{ pt: 1 }}>
              <CustomerPicker
                multiple
                tenant={tenant}
                shopId={company.shop?.id ?? null}
                label="Clientes"
                helperText="Clientes que compran para la empresa. Quitar uno le quita sus permisos en las sucursales."
                value={contacts}
                onChange={setContacts}
              />
              <TextField select label="Contacto principal" value={mainId} onChange={(e) => setMainId(e.target.value === '' ? '' : Number(e.target.value))} fullWidth>
                <MenuItem value="">Sin contacto principal</MenuItem>
                {contacts.map((c) => (
                  <MenuItem key={c.customerId} value={c.customerId}>
                    {c.name}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          )}
          {edit === 'note' && (
            <TextField label="Notas" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={4} autoFocus fullWidth sx={{ mt: 1 }} slotProps={{ htmlInput: { maxLength: 5000 } }} />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEdit(null)} disabled={busy}>
            Cancelar
          </Button>
          <Button variant="contained" onClick={() => void save()} loading={busy}>
            Guardar
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        item={confirmDelete}
        title={(c) => `¿Eliminar la empresa "${c.name}"?`}
        description={(c) => (c.shop ? 'También se eliminará en su tienda Shopify, con sus sucursales. Los clientes no se eliminan.' : 'Se elimina con sus sucursales. Los clientes no se eliminan.')}
        confirmLabel="Eliminar"
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(null)}
      />
    </Stack>
  );
}
