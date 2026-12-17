'use client';

import { type CustomerResponse, customerDisplayName, customerInputSchema, MAX_CUSTOMER_ADDRESSES } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import ReplayIcon from '@mui/icons-material/Replay';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Link from '@/components/ui/Link';
import TextLink from '@/components/ui/TextLink';
import { SHOPIFY_PUSH_LABELS, useRefreshWhile } from '@/features/shops/shopify-push';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { addCustomerComment, deleteCustomerComment, deleteCustomers, retryCustomerPush, updateCustomer } from '../api/customers.api';
import { ACCOUNT_LABELS, addressLines, EMAIL_MARKETING_LABELS, languageName, moneyText, roleLabel, SMS_MARKETING_LABELS, timeAgo } from '../customer-labels';
import AddressDialog from './AddressDialog';
import CommentBox, { type NewComment } from './CommentBox';
import ContactDialog, { type ContactDraft } from './ContactDialog';
import { type AddressDraft, type CustomerFormState, emptyAddress, initialState, mapErrors, removeAddress, toInput, upsertAddress } from './customer-form-state';
import CustomerTimeline from './CustomerTimeline';
import Section from './Section';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/customers */
  listPath: string;
  customer: CustomerResponse;
  canWrite: boolean;
  /** Iniciales de quien mira (avatar del cuadro de comentarios). */
  userInitials: string;
  /** Puede ver productos (para #Productos y #Variantes en los comentarios). */
  canCatalog: boolean;
};

type Part = 'contact' | 'address' | 'note' | 'tags' | 'tax';
type Open = { kind: 'contact' } | { kind: 'note' } | { kind: 'address'; address: AddressDraft; isNew: boolean } | null;

const CHECK_FIELDS = 'Revisa los campos marcados';

/** Fichas con "Mostrar más" abierto: siguen abiertas cuando la ficha se monta de nuevo tras guardar. */
const expanded = new Set<number>();

/**
 * Ficha de un cliente como la de Shopify: resumen arriba, último pedido y cronología a la izquierda;
 * contacto, etiquetas y notas a la derecha. Cada cambio se guarda al momento (desde su diálogo).
 * Al guardar llega otra versión del cliente y la página monta la ficha de nuevo con esos datos.
 */
export default function CustomerDetail({ tenant, listPath, customer, canWrite, userInitials, canCatalog }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  // Comentarios: no cambian la versión del cliente, así que la ficha no se vuelve a montar (solo se refresca).
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const postComment = async (comment: NewComment): Promise<boolean> => {
    setPosting(true);
    try {
      await addCustomerComment(tenant, customer.id, comment);
      router.refresh();
      return true;
    } catch (e) {
      notify(e instanceof ApiError ? e.message : 'No se pudo publicar el comentario', 'error');
      return false;
    } finally {
      setPosting(false);
    }
  };

  const removeComment = async (commentId: number) => {
    setDeletingId(commentId);
    try {
      await deleteCustomerComment(tenant, customer.id, commentId);
      notify('Comentario eliminado');
      router.refresh();
    } catch (e) {
      notify(e instanceof ApiError ? e.message : 'No se pudo eliminar el comentario', 'error');
    } finally {
      setDeletingId(null);
    }
  };
  const hydrated = useHydrated();
  // Hora de referencia para "Cliente desde" (se fija al montar; solo se muestra ya hidratado).
  const [now] = useState(() => Date.now());
  const base = useMemo(() => initialState(customer), [customer]);
  const [open, setOpen] = useState<Open>(null);
  const [saving, setSaving] = useState<Part | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [tags, setTags] = useState(customer.tags);
  const [taxExempt, setTaxExempt] = useState(customer.taxExempt);
  const [showMore, setShowMoreState] = useState(() => expanded.has(customer.id));
  const [contactMenu, setContactMenu] = useState<HTMLElement | null>(null);
  const [addressMenu, setAddressMenu] = useState<{ el: HTMLElement; address: AddressDraft } | null>(null);
  const [removingAddress, setRemovingAddress] = useState<AddressDraft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const sync = customer.shopify;
  const busy = saving !== null;

  const toggleMore = () => {
    if (showMore) expanded.delete(customer.id);
    else expanded.add(customer.id);
    setShowMoreState(!showMore);
  };

  useRefreshWhile(sync?.status === 'pending' && !busy && open === null);

  const show = (next: Open) => {
    setFieldErrors({});
    setError(null);
    setOpen(next);
  };

  /** Guarda el cliente con este cambio. true = guardado (la ficha se vuelve a montar con la versión nueva). */
  const persist = async (patch: Partial<CustomerFormState>, part: Part, done: string): Promise<boolean> => {
    const next = { ...base, ...patch };
    const input = toInput(next);
    const parsed = customerInputSchema.safeParse(input);
    if (!parsed.success) {
      const issues: Record<string, string> = {};
      for (const issue of parsed.error.issues) issues[issue.path.join('.')] ??= issue.message;
      setFieldErrors(mapErrors(issues, next));
      setError(CHECK_FIELDS);
      if (!open) notify(Object.values(issues)[0] ?? CHECK_FIELDS, 'error');
      return false;
    }
    setSaving(part);
    setError(null);
    setFieldErrors({});
    try {
      await updateCustomer(tenant, customer.id, input);
      notify(`${done}${customer.shop ? ' Se envía a Shopify en unos segundos.' : ''}`);
      router.refresh();
      return true;
    } catch (err) {
      const message = err instanceof ApiError ? err.message : 'Ocurrió un error inesperado';
      setFieldErrors(err instanceof ApiError ? mapErrors(err.fieldErrors, next) : {});
      setError(message);
      if (!open) notify(message, 'error');
      setSaving(null);
      return false;
    }
  };

  const saveTags = async (next: string[]) => {
    setTags(next);
    if (!(await persist({ tags: next }, 'tags', 'Etiquetas guardadas.'))) setTags(customer.tags);
  };

  const saveTax = async (exempt: boolean) => {
    setTaxExempt(exempt);
    if (!(await persist({ taxExempt: exempt }, 'tax', 'Impuestos guardados.'))) setTaxExempt(customer.taxExempt);
  };

  const remove = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCustomers(tenant, [customer.id]);
      notify(`Cliente "${customer.displayName}" eliminado`);
      router.push(listPath);
    } catch (err) {
      setDeleteError(err instanceof ApiError ? err.message : 'No se pudo eliminar el cliente');
      setDeleting(false);
    }
  };

  const retry = async () => {
    setRetrying(true);
    try {
      await retryCustomerPush(tenant, customer.id);
      notify('El cliente se volverá a enviar a Shopify');
      router.refresh();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'No se pudo reintentar', 'error');
    } finally {
      setRetrying(false);
    }
  };

  const copyEmail = async () => {
    if (!customer.email) return;
    try {
      await navigator.clipboard.writeText(customer.email);
      notify('Email copiado');
    } catch {
      notify('No se pudo copiar el email', 'error');
    }
  };

  // La predeterminada primero (como Shopify).
  const addresses = [...base.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const addressErrors = (uid: string) =>
    Object.fromEntries(Object.entries(fieldErrors).flatMap(([k, v]) => (k.startsWith(`${uid}.`) ? [[k.slice(uid.length + 1), v]] : [])));
  const contact: ContactDraft = {
    firstName: base.firstName,
    lastName: base.lastName,
    locale: base.locale,
    email: base.email,
    phone: base.phone,
    emailMarketing: base.emailMarketing,
    smsMarketing: base.smsMarketing,
  };
  const emailState = customer.emailMarketingState ? EMAIL_MARKETING_LABELS[customer.emailMarketingState] : null;
  const smsState = customer.smsMarketingState ? SMS_MARKETING_LABELS[customer.smsMarketingState] : null;

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2, flexWrap: 'wrap', rowGap: 1 }}>
        <IconButton component={Link} href={listPath} aria-label="Volver a clientes">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
          {customerDisplayName(customer)}
        </Typography>
        {sync && (
          <Tooltip title={sync.message ?? SHOPIFY_PUSH_LABELS[sync.status].help('del cliente')}>
            <Chip
              size="small"
              variant={sync.status === 'done' ? 'outlined' : 'filled'}
              color={SHOPIFY_PUSH_LABELS[sync.status].color}
              label={`Shopify · ${SHOPIFY_PUSH_LABELS[sync.status].label}`}
            />
          </Tooltip>
        )}
      </Stack>
      {!canWrite && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Tu rol solo permite ver los clientes.
        </Alert>
      )}
      {sync?.status === 'error' && (
        <Alert
          severity="error"
          sx={{ mb: 2 }}
          action={
            canWrite && (
              <Button color="inherit" size="small" startIcon={<ReplayIcon />} onClick={() => void retry()} loading={retrying}>
                Reintentar
              </Button>
            )
          }
        >
          No se pudo enviar a Shopify{sync.message ? `: ${sync.message}` : '.'}
        </Alert>
      )}

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 8 }}>
          <Stack spacing={2.5}>
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Grid container spacing={2}>
                <Stat label="Importe gastado" value={moneyText(customer.amountSpent, customer.currency)} />
                <Stat label="Pedidos" value={String(customer.numberOfOrders)} />
                <Stat
                  label="Cliente desde"
                  value={hydrated ? timeAgo(customer.createdAt, now) : '…'}
                  title={hydrated ? new Date(customer.createdAt).toLocaleDateString('es', { dateStyle: 'long' }) : undefined}
                />
                <Stat label="Tienda" value={customer.shop?.name ?? 'Solo en el ERP'} />
              </Grid>
            </Paper>

            <Section title="Último pedido realizado">
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <ReceiptLongOutlinedIcon sx={{ fontSize: 40, color: 'text.disabled' }} />
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {customer.numberOfOrders === 0
                    ? 'Este cliente aún no ha realizado ningún pedido.'
                    : `Tiene ${customer.numberOfOrders} ${customer.numberOfOrders === 1 ? 'pedido' : 'pedidos'} en Shopify. Se verán aquí cuando esté listo el módulo de pedidos.`}
                </Typography>
              </Stack>
            </Section>

            <Section title="Cronología">
              <Stack spacing={2.5}>
                {canWrite && (
                  <CommentBox tenant={tenant} customerId={customer.id} initials={userInitials} canCatalog={canCatalog} posting={posting} onPost={postComment} />
                )}
                <CustomerTimeline
                  events={customer.timeline}
                  shopName={customer.shop?.name ?? null}
                  tenant={tenant}
                  customerId={customer.id}
                  basePath={listPath.replace(/\/customers$/, '')}
                  onDeleteComment={canWrite ? (id) => void removeComment(id) : undefined}
                  deletingId={deletingId}
                />
              </Stack>
            </Section>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Stack spacing={2.5}>
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1, minHeight: 32 }}>
                <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
                  Información de contacto
                </Typography>
                {canWrite && (
                  <IconButton size="small" aria-label="Acciones de contacto" onClick={(e) => setContactMenu(e.currentTarget)}>
                    <MoreHorizIcon fontSize="small" />
                  </IconButton>
                )}
              </Stack>
              <Stack spacing={0.5}>
                {customer.email && (
                  <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                      <Link href={`mailto:${customer.email}`}>{customer.email}</Link>
                    </Typography>
                    <Tooltip title="Copiar email">
                      <IconButton size="small" aria-label="Copiar email" onClick={() => void copyEmail()}>
                        <ContentCopyOutlinedIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </Stack>
                )}
                {customer.phone && <Typography variant="body2">{customer.phone}</Typography>}
                {!customer.email && !customer.phone && (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    Sin email ni teléfono
                  </Typography>
                )}
                {customer.locale && <Typography variant="body2">Recibirá notificaciones en {languageName(customer.locale)}</Typography>}
                {customer.linked && (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {ACCOUNT_LABELS[customer.state]}
                  </Typography>
                )}
              </Stack>

              <Divider sx={{ my: 1.5 }} />
              <Button
                fullWidth
                color="inherit"
                onClick={toggleMore}
                endIcon={showMore ? <ExpandLessIcon /> : <ExpandMoreIcon />}
                aria-expanded={showMore}
              >
                {showMore ? 'Mostrar menos' : 'Mostrar más'}
              </Button>

              {showMore && (
                <Stack spacing={2} sx={{ mt: 1.5 }}>
                  <Box>
                    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', minHeight: 32 }}>
                      <Typography variant="subtitle2" component="h3">
                        Direcciones
                      </Typography>
                      {canWrite && base.addresses.length < MAX_CUSTOMER_ADDRESSES && (
                        <Tooltip title="Agregar dirección">
                          <IconButton
                            size="small"
                            aria-label="Agregar dirección"
                            onClick={() => show({ kind: 'address', address: emptyAddress(base.addresses.length === 0), isNew: true })}
                          >
                            <AddIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      )}
                    </Stack>
                    {addresses.length === 0 ? (
                      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                        Sin direcciones
                      </Typography>
                    ) : (
                      <Stack spacing={1.5} divider={<Divider flexItem />}>
                        {addresses.map((a) => {
                          const lines = addressLines(a);
                          return (
                            <Stack key={a.uid} direction="row" sx={{ alignItems: 'flex-start', gap: 1 }}>
                              <Box sx={{ flex: 1, minWidth: 0 }}>
                                {a.isDefault && (
                                  <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                                    Dirección predeterminada
                                  </Typography>
                                )}
                                {lines.map((line, i) => (
                                  <Typography key={i} variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                                    {line}
                                  </Typography>
                                ))}
                              </Box>
                              {canWrite && (
                                <IconButton size="small" aria-label={`Acciones de la dirección ${lines[0] ?? ''}`} onClick={(e) => setAddressMenu({ el: e.currentTarget, address: a })}>
                                  <MoreHorizIcon fontSize="small" />
                                </IconButton>
                              )}
                            </Stack>
                          );
                        })}
                      </Stack>
                    )}
                  </Box>

                  <Box>
                    <Typography variant="subtitle2" component="h3" sx={{ mb: 0.75 }}>
                      Suscripciones de marketing
                    </Typography>
                    {customer.emailMarketingState !== 'SUBSCRIBED' && customer.smsMarketingState !== 'SUBSCRIBED' && (
                      <Typography variant="body2" sx={{ color: 'text.secondary', mb: 0.75 }}>
                        No tiene suscripción a ningún canal
                      </Typography>
                    )}
                    <Stack spacing={0.75}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="body2">Email</Typography>
                        <Chip size="small" label={emailState?.label ?? 'No suscrito'} color={emailState?.color ?? 'default'} variant={emailState?.color === 'success' ? 'filled' : 'outlined'} />
                      </Stack>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
                        <Typography variant="body2">SMS</Typography>
                        <Chip size="small" label={smsState?.label ?? 'No suscrito'} color={smsState?.color ?? 'default'} variant={smsState?.color === 'success' ? 'filled' : 'outlined'} />
                      </Stack>
                    </Stack>
                  </Box>

                  <Box>
                    <Typography variant="subtitle2" component="h3">
                      Detalles fiscales personales
                    </Typography>
                    <FormControlLabel
                      disabled={!canWrite || busy}
                      control={<Switch checked={!taxExempt} onChange={(e) => void saveTax(!e.target.checked)} />}
                      label="Recaudar impuestos"
                    />
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                      {taxExempt ? 'Exento de impuestos: no se le cobran.' : 'Se le cobran los impuestos de la tienda.'}
                    </Typography>
                  </Box>
                </Stack>
              )}
            </Paper>

            {customer.companies.length > 0 && (
              <Section title="Empresa">
                <Stack spacing={1.5}>
                  {customer.companies.map((c) => (
                    <Box key={c.id}>
                      <TextLink href={`${listPath}/companies/${c.id}`} variant="body2" sx={{ fontWeight: 500, overflowWrap: 'anywhere' }}>
                        {c.name}
                      </TextLink>
                      {c.title && (
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                          {c.title}
                        </Typography>
                      )}
                      {c.isMainContact && <Chip size="small" color="info" label="Contacto principal" sx={{ mt: 0.5 }} />}
                    </Box>
                  ))}
                </Stack>
              </Section>
            )}

            {customer.companies.length > 0 && (
              <Section title="Permisos">
                <Stack spacing={1.5}>
                  {customer.companies.flatMap((c) =>
                    c.permissions.length === 0
                      ? [
                          <Typography key={c.id} variant="body2" sx={{ color: 'text.secondary' }}>
                            Sin permisos en {c.name}
                          </Typography>,
                        ]
                      : c.permissions.map((p) => (
                          <Box key={`${c.id}-${p.location}`}>
                            <Typography variant="body2" sx={{ color: 'primary.main', fontWeight: 500, overflowWrap: 'anywhere' }}>
                              {p.location}
                            </Typography>
                            <Typography variant="body2">{roleLabel(p.role)}</Typography>
                          </Box>
                        )),
                  )}
                </Stack>
              </Section>
            )}

            {customer.shop && (
              <Section title="Crédito en tienda">
                {customer.storeCredit === null ? (
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {customer.linked ? 'Para verlo, la app necesita el permiso read_store_credit_accounts en Shopify.' : 'Se verá cuando el cliente esté en Shopify.'}
                  </Typography>
                ) : customer.storeCredit.length === 0 || customer.storeCredit.every((c) => Number(c.amount) === 0) ? (
                  <Typography variant="body2">Ninguno</Typography>
                ) : (
                  <Stack spacing={0.5}>
                    {customer.storeCredit.map((c) => (
                      <Typography key={c.currency} variant="body2" sx={{ fontWeight: 600 }}>
                        {moneyText(Number(c.amount).toFixed(2), c.currency)}
                      </Typography>
                    ))}
                  </Stack>
                )}
              </Section>
            )}

            <Section title="Etiquetas">
              <Autocomplete
                multiple
                freeSolo
                options={[]}
                value={tags}
                onChange={(_, next) => void saveTags(next.map((t) => t.trim()).filter(Boolean))}
                disabled={!canWrite || busy}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder={tags.length ? '' : 'Agregar etiquetas'}
                    helperText={canWrite ? 'Escribe y presiona Enter' : undefined}
                    slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Etiquetas' } }}
                  />
                )}
              />
            </Section>

            <Section
              title="Notas"
              action={
                canWrite && (
                  <Tooltip title="Editar notas">
                    <IconButton size="small" aria-label="Editar notas" onClick={() => show({ kind: 'note' })}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )
              }
            >
              <Typography variant="body2" sx={{ color: customer.note ? 'text.primary' : 'text.secondary', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {customer.note || 'Ninguna'}
              </Typography>
            </Section>
          </Stack>
        </Grid>
      </Grid>

      {canWrite && (
        <Stack direction="row" sx={{ mt: 3, pt: 3, borderTop: 1, borderColor: 'divider' }}>
          <Button color="error" variant="outlined" onClick={() => setConfirmDelete(true)} disabled={busy}>
            Eliminar cliente
          </Button>
        </Stack>
      )}

      <Menu anchorEl={contactMenu} open={!!contactMenu} onClose={() => setContactMenu(null)}>
        <MenuItem
          onClick={() => {
            setContactMenu(null);
            show({ kind: 'contact' });
          }}
        >
          Editar información de contacto
        </MenuItem>
      </Menu>
      <Menu anchorEl={addressMenu?.el} open={!!addressMenu} onClose={() => setAddressMenu(null)}>
        <MenuItem
          onClick={() => {
            if (addressMenu) show({ kind: 'address', address: addressMenu.address, isNew: false });
            setAddressMenu(null);
          }}
        >
          Editar dirección
        </MenuItem>
        {addressMenu && !addressMenu.address.isDefault && (
          <MenuItem
            onClick={() => {
              const a = addressMenu.address;
              setAddressMenu(null);
              void persist({ addresses: upsertAddress(base.addresses, { ...a, isDefault: true }) }, 'address', 'Dirección predeterminada cambiada.');
            }}
          >
            Establecer como predeterminada
          </MenuItem>
        )}
        <MenuItem
          sx={{ color: 'error.main' }}
          onClick={() => {
            setRemovingAddress(addressMenu?.address ?? null);
            setError(null);
            setAddressMenu(null);
          }}
        >
          Eliminar dirección
        </MenuItem>
      </Menu>

      <ContactDialog
        open={open?.kind === 'contact'}
        initial={contact}
        saving={saving === 'contact'}
        errors={fieldErrors}
        error={error}
        onClose={() => setOpen(null)}
        onSave={(draft) => void persist(draft, 'contact', 'Información de contacto guardada.')}
      />
      <AddressDialog
        address={open?.kind === 'address' ? open.address : null}
        isNew={open?.kind === 'address' && open.isNew}
        serverErrors={open?.kind === 'address' ? addressErrors(open.address.uid) : undefined}
        saving={saving === 'address'}
        error={open?.kind === 'address' ? error : null}
        onClose={() => setOpen(null)}
        onSave={(address) => void persist({ addresses: upsertAddress(base.addresses, address) }, 'address', 'Dirección guardada.')}
      />
      <NoteDialog
        open={open?.kind === 'note'}
        initial={base.note}
        saving={saving === 'note'}
        error={fieldErrors.note ?? error}
        onClose={() => setOpen(null)}
        onSave={(note) => void persist({ note }, 'note', 'Notas guardadas.')}
      />
      <ConfirmDialog
        item={removingAddress}
        title={() => '¿Eliminar la dirección?'}
        description={(a) => <>{addressLines(a).join(', ')}</>}
        confirmLabel="Eliminar"
        busy={saving === 'address'}
        error={removingAddress ? error : null}
        onConfirm={(a) => void persist({ addresses: removeAddress(base.addresses, a.uid) }, 'address', 'Dirección eliminada.')}
        onCancel={() => setRemovingAddress(null)}
      />
      <ConfirmDialog
        item={confirmDelete ? customer : null}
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

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <Grid size={{ xs: 6, sm: 3 }}>
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Tooltip title={title ?? ''} disableHoverListener={!title}>
        <Typography variant="body1" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
          {value}
        </Typography>
      </Tooltip>
    </Grid>
  );
}

function NoteDialog({
  open,
  initial,
  saving,
  error,
  onClose,
  onSave,
}: {
  open: boolean;
  initial: string;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (note: string) => void;
}) {
  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm">
      {open && <NoteFields initial={initial} saving={saving} error={error} onClose={onClose} onSave={onSave} />}
    </Dialog>
  );
}

function NoteFields({ initial, saving, error, onClose, onSave }: { initial: string; saving: boolean; error: string | null; onClose: () => void; onSave: (note: string) => void }) {
  const [note, setNote] = useState(initial);
  return (
    <>
      <DialogTitle>Editar notas</DialogTitle>
      <DialogContent>
        <TextField
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Notas sobre el cliente"
          error={!!error}
          helperText={error}
          multiline
          minRows={4}
          fullWidth
          autoFocus
          sx={{ mt: 1 }}
          slotProps={{ htmlInput: { 'aria-label': 'Notas' } }}
        />
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="contained" onClick={() => onSave(note)} loading={saving} disabled={note === initial}>
          Guardar
        </Button>
      </DialogActions>
    </>
  );
}
