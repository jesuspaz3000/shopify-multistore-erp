'use client';

import { customerInputSchema, MAX_CUSTOMER_ADDRESSES, type ShopOptionResponse } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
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
import { useLayoutEffect, useRef, useState } from 'react';
import Link from '@/components/ui/Link';
import PhoneField from '@/components/ui/PhoneField';
import UnsavedChangesBar from '@/components/ui/UnsavedChangesBar';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createCustomer } from '../api/customers.api';
import { addressLines, LANGUAGES } from '../customer-labels';
import AddressDialog from './AddressDialog';
import { type AddressDraft, type CustomerFormState, emptyAddress, initialState, mapErrors, removeAddress, toInput, upsertAddress } from './customer-form-state';
import Section from './Section';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers */
  listPath: string;
  canWrite: boolean;
  shops: ShopOptionResponse[];
  /** Tienda elegida arriba (null = todas). */
  shop: string | null;
};

const CHECK_FIELDS = 'Revisa los campos marcados';
const ERP_ONLY = 'erp';
const snapshot = (state: CustomerFormState) => JSON.stringify(toInput(state));

/** Nuevo: en la tienda elegida arriba, o en la única conectada. */
function defaultShop(shops: ShopOptionResponse[], current: string | null): number | null {
  const connected = shops.filter((s) => s.connected);
  return (connected.find((s) => s.handle === current) ?? (current === null && connected.length === 1 ? connected[0] : undefined))?.id ?? null;
}

/** Nuevo cliente, como el formulario de Shopify: datos, direcciones e impuestos a la izquierda; tienda, notas y etiquetas a la derecha. */
export default function CustomerForm({ tenant, listPath, canWrite, shops, shop }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [initial] = useState(() => initialState(undefined, defaultShop(shops, shop)));
  const initialRef = useRef(initial);
  const [state, setState] = useState<CustomerFormState>(initial);
  const [baseline] = useState(() => snapshot(initial));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<{ address: AddressDraft; isNew: boolean } | null>(null);
  const dirty = snapshot(state) !== baseline;
  const disabled = !canWrite;
  const connected = shops.filter((s) => s.connected);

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
      const saved = await createCustomer(tenant, input);
      notify(`Cliente "${saved.displayName}" creado.${saved.shop ? ' Se envía a Shopify en unos segundos.' : ''}`);
      router.push(`${listPath}/${saved.id}`);
      return;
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

  const addressErrors = (uid: string) =>
    Object.fromEntries(Object.entries(errors).flatMap(([k, v]) => (k.startsWith(`${uid}.`) ? [[k.slice(uid.length + 1), v]] : [])));

  return (
    <Box component="form" onSubmit={save} noValidate sx={{ maxWidth: 1100, mx: 'auto' }}>
      <UnsavedChangesBar open={canWrite && dirty} label="Cliente sin guardar" saving={saving} onDiscard={() => router.push(listPath)} />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
        <IconButton component={Link} href={listPath} aria-label="Volver a clientes">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
          Nuevo cliente
        </Typography>
      </Stack>
      {!canWrite && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Tu rol solo permite ver los clientes.
        </Alert>
      )}
      {formError && (
        <Alert severity="error" sx={{ mb: 2 }}>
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
                    select
                    label="Idioma"
                    value={state.locale}
                    onChange={(e) => set({ locale: e.target.value })}
                    error={!!errors.locale}
                    helperText={errors.locale ?? 'El cliente recibirá las notificaciones en este idioma'}
                    disabled={disabled}
                    slotProps={{ select: { native: true }, inputLabel: { shrink: true } }}
                    fullWidth
                  >
                    <option value="">El de la tienda</option>
                    {LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </TextField>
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
            </Section>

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
          <span />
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
    </Box>
  );
}
