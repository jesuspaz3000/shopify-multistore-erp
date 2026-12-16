'use client';

import {
  type CustomerResponse,
  type CustomerState,
  customerDisplayName,
  customerInputSchema,
  MAX_CUSTOMER_ADDRESSES,
  type ShopOptionResponse,
} from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ReplayIcon from '@mui/icons-material/Replay';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Link from '@/components/ui/Link';
import PhoneField from '@/components/ui/PhoneField';
import UnsavedChangesBar from '@/components/ui/UnsavedChangesBar';
import { SHOPIFY_PUSH_LABELS, useRefreshWhile } from '@/features/shops/shopify-push';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createCustomer, deleteCustomers, retryCustomerPush, updateCustomer } from '../api/customers.api';
import { addressLines, moneyText } from '../customer-labels';
import AddressDialog from './AddressDialog';
import { type AddressDraft, type CustomerFormState, emptyAddress, initialState, mapErrors, removeAddress, toInput, upsertAddress } from './customer-form-state';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers */
  listPath: string;
  /** Cliente a editar; sin él se crea uno nuevo. */
  customer?: CustomerResponse;
  canWrite: boolean;
  shops: ShopOptionResponse[];
  /** Tienda elegida arriba (null = todas). */
  shop: string | null;
};

const CHECK_FIELDS = 'Revisa los campos marcados';
const STALE_PREFIX = 'Otra persona';
const ERP_ONLY = 'erp';
const snapshot = (state: CustomerFormState) => JSON.stringify(toInput(state));

const ACCOUNT_LABELS: Record<CustomerState, string> = {
  ENABLED: 'Tiene cuenta en la tienda',
  INVITED: 'Invitado a crear su cuenta',
  DECLINED: 'Rechazó la invitación a crear su cuenta',
  DISABLED: 'Sin cuenta en la tienda',
};

/** Nuevo: en la tienda elegida arriba, o en la única conectada. */
function defaultShop(shops: ShopOptionResponse[], current: string | null): number | null {
  const connected = shops.filter((s) => s.connected);
  return (connected.find((s) => s.handle === current) ?? (current === null && connected.length === 1 ? connected[0] : undefined))?.id ?? null;
}

function Section({ title, action, children }: { title?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }}>
      {(title || action) && (
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1.5, gap: 1 }}>
          <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
            {title}
          </Typography>
          {action}
        </Stack>
      )}
      {children}
    </Paper>
  );
}

/** Ficha del cliente al estilo de Shopify: datos, direcciones e impuestos a la izquierda; tienda, notas y etiquetas a la derecha. */
export default function CustomerForm({ tenant, listPath, customer, canWrite, shops, shop }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [initial, setInitial] = useState(() => initialState(customer, defaultShop(shops, shop)));
  const initialRef = useRef(initial);
  const [state, setState] = useState<CustomerFormState>(initial);
  const [baseline, setBaseline] = useState(() => snapshot(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ address: AddressDraft; isNew: boolean } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const dirty = snapshot(state) !== baseline;
  const disabled = !canWrite;
  const connected = shops.filter((s) => s.connected);
  const sync = customer?.shopify ?? null;

  useRefreshWhile(sync?.status === 'pending' && !dirty);

  // Next 16 conserva las páginas ocultas (<Activity>): al salir se descarta lo escrito.
  useLayoutEffect(
    () => () => {
      setState(initialRef.current);
      setErrors({});
      setFormError(null);
      setSaving(false);
      setEditing(null);
    },
    [],
  );

  const set = (patch: Partial<CustomerFormState>, clear: string[] = Object.keys(patch)) => {
    setState((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !clear.some((c) => k === c || k.startsWith(`${c}.`)))));
    setFormError((prev) => (prev === CHECK_FIELDS ? null : prev));
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const input = toInput(state);
    const parsed = customerInputSchema.safeParse(input);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[issue.path.join('.')] ??= issue.message;
      setErrors(mapErrors(next, state));
      setFormError(CHECK_FIELDS);
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      const saved = customer ? await updateCustomer(tenant, customer.id, input) : await createCustomer(tenant, input);
      const sent = saved.shop ? ' Se envía a Shopify en unos segundos.' : '';
      if (!customer) {
        notify(`Cliente "${saved.displayName}" creado.${sent}`);
        router.push(`${listPath}/${saved.id}`);
        return;
      }
      const next = initialState(saved);
      initialRef.current = next;
      setInitial(next);
      setState(next);
      setBaseline(snapshot(next));
      notify(`Cliente guardado.${sent}`);
      router.refresh();
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(mapErrors(error.fieldErrors, state));
        setFormError(error.message);
      } else {
        setFormError('Ocurrió un error inesperado');
      }
    }
    setSaving(false);
  };

  const remove = async () => {
    if (!customer) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCustomers(tenant, [customer.id]);
      notify(`Cliente "${customer.displayName}" eliminado`);
      router.push(listPath);
    } catch (error) {
      setDeleteError(error instanceof ApiError ? error.message : 'No se pudo eliminar el cliente');
      setDeleting(false);
    }
  };

  const retry = async () => {
    if (!customer) return;
    setRetrying(true);
    try {
      await retryCustomerPush(tenant, customer.id);
      notify('El cliente se volverá a enviar a Shopify');
      router.refresh();
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'No se pudo reintentar', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const addressErrors = (uid: string) =>
    Object.fromEntries(Object.entries(errors).flatMap(([k, v]) => (k.startsWith(`${uid}.`) ? [[k.slice(uid.length + 1), v]] : [])));
  const title = customer ? customerDisplayName(customer) : 'Nuevo cliente';

  return (
    <Box component="form" onSubmit={save} noValidate sx={{ maxWidth: 1100, mx: 'auto' }}>
      <UnsavedChangesBar open={canWrite && dirty} label={customer ? 'Cambios sin guardar' : 'Cliente sin guardar'} saving={saving} onDiscard={customer ? () => setState(initial) : () => router.push(listPath)} />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
        <IconButton component={Link} href={listPath} aria-label="Volver a clientes">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
          {title}
        </Typography>
      </Stack>
      {!canWrite && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Tu rol solo permite ver los clientes.
        </Alert>
      )}
      {formError && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            formError.startsWith(STALE_PREFIX) ? (
              <Button color="inherit" size="small" onClick={() => window.location.reload()}>
                Recargar
              </Button>
            ) : undefined
          }
        >
          {formError}
        </Alert>
      )}

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 8 }}>
          <Stack spacing={2.5}>
            <Section title="Información del cliente">
              <Grid container spacing={2}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Nombre"
                    value={state.firstName}
                    onChange={(e) => set({ firstName: e.target.value })}
                    error={!!errors.firstName}
                    helperText={errors.firstName}
                    disabled={disabled}
                    autoComplete="off"
                    fullWidth
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField label="Apellido" value={state.lastName} onChange={(e) => set({ lastName: e.target.value })} error={!!errors.lastName} helperText={errors.lastName} disabled={disabled} autoComplete="off" fullWidth />
                </Grid>
                <Grid size={12}>
                  <TextField
                    label="Email"
                    type="email"
                    value={state.email}
                    onChange={(e) => set({ email: e.target.value, ...(e.target.value ? {} : { emailMarketing: false }) })}
                    error={!!errors.email}
                    helperText={errors.email}
                    disabled={disabled}
                    autoComplete="off"
                    fullWidth
                  />
                </Grid>
                <Grid size={12}>
                  <PhoneField
                    value={state.phone}
                    onChange={(phone) => set({ phone, ...(phone ? {} : { smsMarketing: false }) })}
                    error={!!errors.phone}
                    helperText={errors.phone}
                    disabled={disabled}
                  />
                </Grid>
              </Grid>
              <Stack sx={{ mt: 1.5 }}>
                <FormControlLabel
                  disabled={disabled || !state.email.trim()}
                  control={<Checkbox checked={state.emailMarketing} onChange={(e) => set({ emailMarketing: e.target.checked }, ['emailMarketing', 'email'])} />}
                  label="El cliente aceptó recibir correos de marketing"
                />
                <FormControlLabel
                  disabled={disabled || !state.phone.trim()}
                  control={<Checkbox checked={state.smsMarketing} onChange={(e) => set({ smsMarketing: e.target.checked }, ['smsMarketing', 'phone'])} />}
                  label="El cliente aceptó recibir mensajes SMS de marketing"
                />
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  Suscribe al cliente solo si te dio su permiso.
                </Typography>
              </Stack>
            </Section>

            <Section
              title="Direcciones"
              action={
                !disabled && (
                  <Button
                    size="small"
                    startIcon={<AddIcon />}
                    disabled={state.addresses.length >= MAX_CUSTOMER_ADDRESSES}
                    onClick={() => setEditing({ address: emptyAddress(state.addresses.length === 0), isNew: true })}
                  >
                    Agregar dirección
                  </Button>
                )
              }
            >
              {state.addresses.length === 0 ? (
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  Sin direcciones.
                </Typography>
              ) : (
                <Stack spacing={1.5}>
                  {state.addresses.map((a) => {
                    const lines = addressLines(a);
                    const failed = Object.keys(addressErrors(a.uid)).length > 0;
                    return (
                      <Paper key={a.uid} variant="outlined" sx={{ p: 1.5, display: 'flex', gap: 1, alignItems: 'flex-start', borderColor: failed ? 'error.main' : undefined }}>
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                          {a.isDefault && <Chip size="small" label="Predeterminada" sx={{ mb: 0.5 }} />}
                          {lines.map((line, i) => (
                            <Typography key={i} variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                              {line}
                            </Typography>
                          ))}
                          {failed && (
                            <Typography variant="caption" sx={{ color: 'error.main' }}>
                              Revisa esta dirección
                            </Typography>
                          )}
                        </Box>
                        {!disabled && (
                          <Stack direction="row">
                            {!a.isDefault && (
                              <Tooltip title="Establecer como predeterminada">
                                <IconButton
                                  size="small"
                                  aria-label={`Establecer como predeterminada ${lines[0] ?? ''}`}
                                  onClick={() => set({ addresses: upsertAddress(state.addresses, { ...a, isDefault: true }) }, ['addresses'])}
                                >
                                  <StarBorderIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}
                            <Tooltip title="Editar dirección">
                              <IconButton size="small" aria-label={`Editar dirección ${lines[0] ?? ''}`} onClick={() => setEditing({ address: a, isNew: false })}>
                                <EditOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Quitar dirección">
                              <IconButton size="small" aria-label={`Quitar dirección ${lines[0] ?? ''}`} onClick={() => set({ addresses: removeAddress(state.addresses, a.uid) }, [a.uid, 'addresses'])}>
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Stack>
                        )}
                      </Paper>
                    );
                  })}
                </Stack>
              )}
              {errors.addresses && (
                <Alert severity="error" sx={{ mt: 1.5 }}>
                  {errors.addresses}
                </Alert>
              )}
            </Section>

            <Section title="Impuestos">
              <FormControlLabel
                disabled={disabled}
                control={<Switch checked={!state.taxExempt} onChange={(e) => set({ taxExempt: !e.target.checked })} />}
                label="Cobrar impuestos"
              />
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {state.taxExempt ? 'Este cliente está exento: no se le cobran impuestos.' : 'Se le cobran los impuestos de la tienda.'}
              </Typography>
            </Section>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Stack spacing={2.5}>
            <Section title="Tienda">
              {customer ? (
                customer.shop ? (
                  <Stack spacing={1}>
                    <Typography variant="body2">{customer.shop.name}</Typography>
                    {sync ? (
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Tooltip title={sync.message ?? SHOPIFY_PUSH_LABELS[sync.status].help('del cliente')}>
                          <Chip size="small" variant={sync.status === 'done' ? 'outlined' : 'filled'} color={SHOPIFY_PUSH_LABELS[sync.status].color} label={`Shopify · ${SHOPIFY_PUSH_LABELS[sync.status].label}`} />
                        </Tooltip>
                        {canWrite && sync.status === 'error' && (
                          <Button size="small" startIcon={<ReplayIcon />} onClick={() => void retry()} loading={retrying}>
                            Reintentar
                          </Button>
                        )}
                      </Stack>
                    ) : (
                      <Chip size="small" variant="outlined" color="success" label="Shopify · Al día" sx={{ alignSelf: 'flex-start' }} />
                    )}
                    {sync?.status === 'error' && sync.message && <Alert severity="error">{sync.message}</Alert>}
                  </Stack>
                ) : (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    Solo en el ERP (no está en ninguna tienda).
                  </Typography>
                )
              ) : (
                <TextField
                  select
                  label="Crear en"
                  value={state.shopId ?? ERP_ONLY}
                  onChange={(e) => set({ shopId: e.target.value === ERP_ONLY ? null : Number(e.target.value) })}
                  error={!!errors.shopId}
                  helperText={errors.shopId ?? 'En Shopify cada cliente es de una sola tienda'}
                  disabled={disabled}
                  fullWidth
                >
                  {connected.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.name}
                    </MenuItem>
                  ))}
                  <MenuItem value={ERP_ONLY}>Solo en el ERP</MenuItem>
                </TextField>
              )}
            </Section>

            {customer && (
              <Section title="Resumen">
                <Stack spacing={0.75}>
                  <Summary label="Pedidos" value={String(customer.numberOfOrders)} />
                  <Summary label="Importe gastado" value={moneyText(customer.amountSpent, customer.currency)} />
                  <Summary label="Cliente desde" value={new Date(customer.createdAt).toLocaleDateString('es', { timeZone: 'UTC' })} />
                  {customer.linked && <Summary label="Cuenta" value={ACCOUNT_LABELS[customer.state]} />}
                </Stack>
              </Section>
            )}

            <Section title="Notas">
              <TextField
                value={state.note}
                onChange={(e) => set({ note: e.target.value })}
                placeholder="Notas sobre el cliente"
                error={!!errors.note}
                helperText={errors.note}
                disabled={disabled}
                multiline
                minRows={3}
                fullWidth
                slotProps={{ htmlInput: { 'aria-label': 'Notas' } }}
              />
            </Section>

            <Section title="Etiquetas">
              <Autocomplete
                multiple
                freeSolo
                options={[]}
                value={state.tags}
                onChange={(_, tags) => set({ tags: tags.map((t) => t.trim()).filter(Boolean) })}
                disabled={disabled}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder={state.tags.length ? '' : 'Ej. Mayorista'}
                    error={!!errors.tags}
                    helperText={errors.tags ?? 'Escribe y presiona Enter'}
                    slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Etiquetas' } }}
                  />
                )}
              />
            </Section>
          </Stack>
        </Grid>
      </Grid>

      {canWrite && (
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 3, pt: 3, borderTop: 1, borderColor: 'divider' }}>
          {customer ? (
            <Button color="error" variant="outlined" onClick={() => setConfirmDelete(true)} disabled={saving}>
              Eliminar cliente
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" variant="contained" disabled={!dirty} loading={saving}>
            Guardar
          </Button>
        </Stack>
      )}

      <AddressDialog
        address={editing?.address ?? null}
        isNew={editing?.isNew ?? false}
        serverErrors={editing ? addressErrors(editing.address.uid) : undefined}
        onClose={() => setEditing(null)}
        onSave={(address) => {
          set({ addresses: upsertAddress(state.addresses, address) }, [address.uid, 'addresses']);
          setEditing(null);
        }}
      />
      <ConfirmDialog
        item={confirmDelete ? (customer ?? null) : null}
        title={() => '¿Eliminar el cliente?'}
        description={(c) => (
          <>
            <strong>{c.displayName}</strong> se eliminará{c.shop ? ` también en Shopify (${c.shop.name})` : ''}. Esta acción no se puede deshacer.
          </>
        )}
        busy={deleting}
        error={deleteError}
        onConfirm={() => void remove()}
        onCancel={() => {
          setConfirmDelete(false);
          setDeleteError(null);
        }}
      />
    </Box>
  );
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', gap: 2 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ textAlign: 'right' }}>
        {value}
      </Typography>
    </Stack>
  );
}
