'use client';

import { type DraftOrderDetail, ORDER_PAYMENT_TERMS, ORDER_PAYMENT_TERMS_LABELS, type OrderCalculation, type OrderLookupCustomer, type OrderPaymentTerms } from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloseIcon from '@mui/icons-material/Close';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import SearchIcon from '@mui/icons-material/Search';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import NextLink from '@/components/ui/Link';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { calculateOrder, completeDraftOrder, createOrder, deleteDraftOrder, lookupOrderItems, saveDraftOrder, updateDraftOrder } from '../api/orders.api';
import { addVariants, calculationKey, type DraftLine, type DraftState, draftKey, emptyDraft, fromDraftOrder, lineKey, parsePrice, toDraftInput, type WeightUnit } from '../order-draft';
import { DraftStatusBadge, itemsLabel, money } from '../order-labels';
import ProductPickerDialog from './ProductPickerDialog';

type ShopOption = { id: number; name: string; currency: string };

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/orders */
  listPath: string;
  /** Tiendas conectadas donde se puede crear (la de la URL primero). */
  shops: ShopOption[];
  /** Borrador de Shopify abierto en el editor (sin él, es un pedido nuevo). */
  existing?: DraftOrderDetail;
};

type DialogKind = 'custom' | 'discount' | 'shipping' | 'terms' | 'delete' | null;

/**
 * "Crear pedido" de Shopify: productos, pago calculado por Shopify y, a la derecha, cliente, notas, moneda y etiquetas.
 * Con `existing` edita un borrador: se guarda en Shopify, se elimina o se convierte en pedido.
 */
export default function OrderCreate({ tenant, listPath, shops, existing }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const [shopId, setShopId] = useState(shops[0]!.id);
  const shop = shops.find((s) => s.id === shopId)!;
  const [draft, setDraft] = useState<DraftState>(() => (existing ? fromDraftOrder(existing) : emptyDraft()));
  /** Lo último guardado del borrador (para saber si hay cambios). */
  const [savedKey, setSavedKey] = useState(() => (existing ? draftKey(fromDraftOrder(existing)) : null));
  const [saving, setSaving] = useState(false);
  const [currencies, setCurrencies] = useState<string[]>([shop.currency]);
  const [calcResult, setCalc] = useState<OrderCalculation | null>(null);
  const [calcFailure, setCalcError] = useState<string | null>(null);
  /** Para qué borrador es el último cálculo (no se cobra con totales de antes de un cambio). */
  const [calcFor, setCalcFor] = useState<string | null>(null);
  const [calculating, setCalculating] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const calcRequest = useRef(0);

  const currency = draft.currency ?? shop.currency;
  const hasLines = draft.lines.length > 0;
  const calc = hasLines ? calcResult : null;
  const calcError = hasLines ? calcFailure : null;
  const update = (patch: Partial<DraftState>) => setDraft((d) => ({ ...d, ...patch }));
  const setLines = (fn: (lines: DraftLine[]) => DraftLine[]) => setDraft((d) => ({ ...d, lines: fn(d.lines) }));

  // Monedas activas de la tienda (para "Moneda").
  useEffect(() => {
    let alive = true;
    lookupOrderItems(tenant, shopId, 'customers', '')
      .then((r) => alive && setCurrencies(r.currencies))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [tenant, shopId]);

  // Shopify calcula impuestos, descuentos y totales cada vez que cambia algo que los afecta.
  const key = calculationKey(draft);
  useEffect(() => {
    const id = ++calcRequest.current;
    // Sin productos no hay nada que calcular (lo anterior se ignora: ver `calc` abajo).
    if (!draft.lines.length) return;
    const timer = setTimeout(async () => {
      setCalculating(true);
      try {
        const res = await calculateOrder(tenant, { shopId, draft: toDraftInput(draft) });
        if (id === calcRequest.current) {
          setCalc(res);
          setCalcError(null);
          setCalcFor(key);
        }
      } catch (e) {
        if (id === calcRequest.current) setCalcError(e instanceof ApiError ? e.message : 'Shopify no pudo calcular el pedido');
      } finally {
        if (id === calcRequest.current) setCalculating(false);
      }
    }, 400);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` resume todo lo que afecta al cálculo
  }, [key, tenant, shopId]);

  const create = async (payment: { kind: 'paid' } | { kind: 'pending'; terms: OrderPaymentTerms }) => {
    setCreating(true);
    setError(null);
    try {
      const res = existing
        ? await completeDraftOrder(tenant, existing.id, { draft: toDraftInput(draft), payment })
        : await createOrder(tenant, { shopId, draft: toDraftInput(draft), payment });
      notify(`Pedido ${res.name} creado`);
      setDialog(null);
      router.push(`${listPath}/${res.id}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo crear el pedido en Shopify');
      setCreating(false);
    }
  };

  const draftsPath = `${listPath}/drafts`;
  const dirty = existing ? draftKey(draft) !== savedKey : hasLines;

  /** Pedido nuevo: lo guarda como borrador. Borrador: guarda los cambios. */
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      if (existing) {
        const res = await updateDraftOrder(tenant, existing.id, { draft: toDraftInput(draft) });
        const next = fromDraftOrder(res);
        setDraft(next);
        setSavedKey(draftKey(next));
        notify('Borrador guardado');
        router.refresh();
      } else {
        const res = await saveDraftOrder(tenant, { shopId, draft: toDraftInput(draft) });
        notify(`Borrador ${res.name} guardado`);
        router.push(`${draftsPath}/${res.id}`);
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo guardar el borrador en Shopify');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!existing) return;
    setSaving(true);
    setError(null);
    try {
      await deleteDraftOrder(tenant, existing.id);
      notify(`Borrador ${existing.name} eliminado`);
      setDialog(null);
      router.push(draftsPath);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo eliminar el borrador en Shopify');
      setSaving(false);
    }
  };

  const changeShop = (id: number) => {
    setShopId(id);
    setDraft(emptyDraft());
    setCalc(null);
  };

  const ready = hasLines && calc !== null && calcFor === key && !calcError && !calculating;

  return (
    <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
      <Stack direction="row" sx={{ alignItems: 'center', mb: 2, gap: 1, flexWrap: 'wrap' }}>
        <IconButton component={NextLink} href={existing ? draftsPath : listPath} aria-label={existing ? 'Volver a borradores' : 'Volver a pedidos'}>
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
          {existing ? existing.name : 'Crear pedido'}
        </Typography>
        {existing && <DraftStatusBadge status={existing.status} />}
        <Stack direction="row" spacing={1} sx={{ ml: 'auto', alignItems: 'center' }}>
          {existing?.adminUrl && (
            <Button variant="outlined" size="small" endIcon={<OpenInNewIcon />} href={existing.adminUrl} target="_blank" rel="noopener noreferrer">
              Ver en Shopify
            </Button>
          )}
          {existing && (
            <Button variant="outlined" size="small" color="error" disabled={saving || creating} onClick={() => setDialog('delete')}>
              Eliminar
            </Button>
          )}
          <Button
            variant={existing ? 'contained' : 'outlined'}
            size="small"
            disabled={!dirty || !hasLines || creating}
            loading={saving && dialog !== 'delete'}
            onClick={() => void save()}
          >
            {existing ? 'Guardar' : 'Guardar como borrador'}
          </Button>
        </Stack>
      </Stack>
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 8 }}>
          <Stack spacing={2.5}>
            {/* ---------- productos ---------- */}
            <Box>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
                Productos
              </Typography>
              {hasLines ? (
                <Paper variant="outlined" sx={{ p: 2 }}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 1 }}>
                    <TextField
                      size="small"
                      fullWidth
                      placeholder="Buscar productos"
                      value={pickerQuery}
                      onChange={(e) => {
                        setPickerQuery(e.target.value);
                        setPickerOpen(true);
                      }}
                      onClick={() => setPickerOpen(true)}
                      slotProps={{
                        htmlInput: { 'aria-label': 'Buscar productos para agregar', readOnly: pickerOpen },
                        input: {
                          startAdornment: (
                            <InputAdornment position="start">
                              <SearchIcon fontSize="small" />
                            </InputAdornment>
                          ),
                        },
                      }}
                    />
                    <Button variant="outlined" sx={{ flexShrink: 0 }} onClick={() => setPickerOpen(true)}>
                      Explorar
                    </Button>
                    <Button variant="outlined" sx={{ flexShrink: 0 }} startIcon={<AddIcon />} onClick={() => setDialog('custom')}>
                      Artículo personalizado
                    </Button>
                  </Stack>
                  {draft.lines.map((line, i) => (
                    <LineEditor
                      key={line.key}
                      line={line}
                      currency={currency}
                      shopCurrency={shop.currency}
                      total={calc?.lineItems[i]?.total ?? null}
                      onQuantity={(quantity) => setLines((ls) => ls.map((l) => (l.key === line.key ? { ...l, quantity } : l)))}
                      onRemove={() => setLines((ls) => ls.filter((l) => l.key !== line.key))}
                    />
                  ))}
                </Paper>
              ) : (
                <Paper variant="outlined" sx={{ p: 3, borderStyle: 'dashed', display: 'flex', justifyContent: 'center', gap: 1, flexWrap: 'wrap' }}>
                  <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setPickerOpen(true)}>
                    Producto
                  </Button>
                  <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setDialog('custom')}>
                    Artículo personalizado
                  </Button>
                </Paper>
              )}
            </Box>

            {/* ---------- pago ---------- */}
            <Box>
              <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
                Pago
              </Typography>
              <Paper variant="outlined" sx={{ overflow: 'hidden' }} aria-busy={calculating}>
                <Box sx={{ p: 2 }}>
                  <PayRow label="Subtotal" detail={calc ? itemsLabel(calc.itemsCount) : undefined} value={money(calc?.subtotal ?? 0, currency)} />
                  <PayRow
                    label={
                      <LinkAction disabled={!hasLines} onClick={() => setDialog('discount')}>
                        {draft.discount ? 'Descuento' : 'Agregar descuento'}
                      </LinkAction>
                    }
                    detail={draft.discount?.reason || undefined}
                    value={calc && calc.discount > 0 ? `-${money(calc.discount, currency)}` : money(0, currency)}
                    muted={!draft.discount}
                  />
                  <PayRow
                    label={
                      <LinkAction disabled={!hasLines} onClick={() => setDialog('shipping')}>
                        {draft.shipping ? 'Envío' : 'Agregar envío o entrega'}
                      </LinkAction>
                    }
                    detail={draft.shipping?.title}
                    value={money(calc?.shipping ?? 0, currency)}
                    muted={!draft.shipping}
                  />
                  <PayRow
                    label={
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                        <span>Impuesto estimado</span>
                        <Tooltip title="Shopify calcula los impuestos según la dirección del cliente y la configuración de la tienda.">
                          <InfoOutlinedIcon sx={{ fontSize: 16 }} />
                        </Tooltip>
                      </Stack>
                    }
                    detail={calc ? (calc.taxesIncluded ? 'Incluido en los precios' : undefined) : 'No calculado'}
                    value={calc ? money(calc.taxes, currency) : ''}
                    muted={!calc}
                  />
                  <PayRow label="Total" value={`${money(calc?.total ?? 0, currency)} ${currency}`} bold />
                </Box>
                {calc?.warnings.map((w) => (
                  <Alert key={w} severity="warning" icon={<WarningAmberIcon />} sx={{ mx: 2, mb: 2 }}>
                    {w}
                  </Alert>
                ))}
                {calcError && (
                  <Alert severity="error" sx={{ mx: 2, mb: 2 }}>
                    {calcError}
                  </Alert>
                )}
                <Box sx={{ px: 2, py: 1.5, bgcolor: 'action.hover', borderTop: 1, borderColor: 'divider' }}>
                  {hasLines ? (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ justifyContent: 'flex-end' }}>
                      <Button variant="outlined" disabled={!ready || creating} onClick={() => setDialog('terms')}>
                        Pago pendiente
                      </Button>
                      <Button variant="contained" disabled={!ready} loading={creating && dialog !== 'terms'} onClick={() => void create({ kind: 'paid' })}>
                        Marcar como pagado
                      </Button>
                    </Stack>
                  ) : (
                    <Typography variant="body2">Agrega un producto para calcular el total y ver las opciones de pago</Typography>
                  )}
                </Box>
              </Paper>
            </Box>
          </Stack>
        </Grid>

        {/* ---------- lateral ---------- */}
        <Grid size={{ xs: 12, md: 4 }}>
          <Paper variant="outlined">
            {shops.length > 1 && !existing && (
              <Side title="Tienda">
                <TextField select fullWidth size="small" value={shopId} onChange={(e) => changeShop(Number(e.target.value))} slotProps={{ htmlInput: { 'aria-label': 'Tienda' } }}>
                  {shops.map((s) => (
                    <MenuItem key={s.id} value={s.id}>
                      {s.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Side>
            )}
            <Side title="Detalles de contacto">
              {draft.customer ? (
                <CustomerCard
                  customer={draft.customer}
                  company={existing && existing.customer?.id === draft.customer.id ? existing.company : null}
                  onRemove={() => update({ customer: null })}
                />
              ) : (
                <CustomerSearch tenant={tenant} shopId={shopId} onPick={(customer) => update({ customer })} />
              )}
            </Side>
            <Side
              title="Notas"
              action={
                !noteOpen && (
                  <Tooltip title={draft.note ? 'Editar nota' : 'Agregar nota'}>
                    <IconButton size="small" aria-label={draft.note ? 'Editar nota' : 'Agregar nota'} onClick={() => setNoteOpen(true)}>
                      <AddIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                )
              }
            >
              {noteOpen ? (
                <TextField
                  autoFocus
                  multiline
                  minRows={2}
                  fullWidth
                  size="small"
                  value={draft.note}
                  onChange={(e) => update({ note: e.target.value })}
                  onBlur={() => setNoteOpen(false)}
                  slotProps={{ htmlInput: { 'aria-label': 'Nota del pedido', maxLength: 5000 } }}
                />
              ) : (
                <Typography variant="body2" sx={{ color: draft.note ? 'text.primary' : 'text.secondary', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                  {draft.note || 'No hay notas'}
                </Typography>
              )}
            </Side>
            <Side title="Moneda">
              <TextField
                select
                fullWidth
                size="small"
                value={currency}
                onChange={(e) => update({ currency: e.target.value === shop.currency ? null : e.target.value })}
                slotProps={{ htmlInput: { 'aria-label': 'Moneda' } }}
              >
                {currencies.map((c) => (
                  <MenuItem key={c} value={c}>
                    {currencyName(c)}
                  </MenuItem>
                ))}
              </TextField>
            </Side>
            <Side title="Etiquetas" last>
              <Autocomplete
                multiple
                freeSolo
                size="small"
                options={[]}
                value={draft.tags}
                onChange={(_, next) => update({ tags: [...new Set(next.map((t) => t.trim()).filter(Boolean))].slice(0, 250) })}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder={draft.tags.length ? '' : 'Agregar etiquetas'}
                    slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Etiquetas del pedido', maxLength: 40 } }}
                  />
                )}
              />
            </Side>
          </Paper>
        </Grid>
      </Grid>

      <ProductPickerDialog
        open={pickerOpen}
        tenant={tenant}
        shopId={shopId}
        currency={shop.currency}
        initialQuery={pickerQuery}
        onClose={() => {
          setPickerOpen(false);
          setPickerQuery('');
        }}
        onAdd={(picked) => {
          setLines((ls) => addVariants(ls, picked));
          setPickerOpen(false);
          setPickerQuery('');
        }}
      />
      {dialog === 'custom' && (
        <CustomItemDialog
          currency={currency}
          onCancel={() => setDialog(null)}
          onAdd={(line) => {
            setLines((ls) => [...ls, line]);
            setDialog(null);
          }}
        />
      )}
      {dialog === 'discount' && (
        <DiscountDialog
          currency={currency}
          value={draft.discount}
          onCancel={() => setDialog(null)}
          onSave={(discount) => {
            update({ discount });
            setDialog(null);
          }}
        />
      )}
      {dialog === 'shipping' && (
        <ShippingDialog
          currency={currency}
          value={draft.shipping}
          onCancel={() => setDialog(null)}
          onSave={(shipping) => {
            update({ shipping });
            setDialog(null);
          }}
        />
      )}
      {dialog === 'terms' && <TermsDialog busy={creating} error={error} onCancel={() => setDialog(null)} onConfirm={(terms) => void create({ kind: 'pending', terms })} />}
      {dialog === 'delete' && existing && (
        <Dialog open onClose={saving ? undefined : () => setDialog(null)} maxWidth="xs" fullWidth>
          <DialogTitle>¿Eliminar el borrador {existing.name}?</DialogTitle>
          <DialogContent>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              Se elimina en Shopify y no se puede deshacer.
            </Typography>
            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDialog(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button variant="contained" color="error" loading={saving} onClick={() => void remove()}>
              Eliminar borrador
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </Box>
  );
}

// ---------- piezas ----------

const currencyName = (code: string) => {
  try {
    const name = new Intl.DisplayNames('es', { type: 'currency' }).of(code) ?? code;
    const symbol = new Intl.NumberFormat('es', { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value;
    return `${name[0]!.toUpperCase()}${name.slice(1)} (${code}${symbol && symbol !== code ? ` ${symbol}` : ''})`;
  } catch {
    return code;
  }
};

function Side({ title, action, last, children }: { title: string; action?: ReactNode; last?: boolean; children: ReactNode }) {
  return (
    <Box sx={{ p: 2, ...(last ? {} : { borderBottom: 1, borderColor: 'divider' }) }}>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 1, minHeight: 28 }}>
        <Typography variant="subtitle2" component="h2" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Box>
  );
}

function LinkAction({ disabled, onClick, children }: { disabled: boolean; onClick: () => void; children: ReactNode }) {
  if (disabled) return <span>{children}</span>;
  return (
    <Link component="button" type="button" variant="body2" onClick={onClick} sx={{ textAlign: 'left' }}>
      {children}
    </Link>
  );
}

function PayRow({ label, detail, value, bold, muted }: { label: ReactNode; detail?: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <Stack direction="row" spacing={2} sx={{ py: 0.5, alignItems: 'center', color: muted ? 'text.secondary' : 'text.primary' }}>
      <Typography component="div" variant="body2" sx={{ width: 180, flexShrink: 0, fontWeight: bold ? 600 : 400 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ flex: 1, minWidth: 0, color: 'text.secondary' }}>
        {detail}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: bold ? 600 : 400, whiteSpace: 'nowrap' }}>
        {value}
      </Typography>
    </Stack>
  );
}

function LineEditor(props: {
  line: DraftLine;
  currency: string;
  shopCurrency: string;
  total: number | null;
  onQuantity: (n: number) => void;
  onRemove: () => void;
}) {
  const { line } = props;
  const title = line.kind === 'variant' ? line.productTitle : line.title;
  const [qty, setQty] = useState(String(line.quantity));
  const commit = (text: string) => {
    const n = Math.round(Number(text));
    if (Number.isFinite(n) && n >= 1 && n <= 100_000) props.onQuantity(n);
    else setQty(String(line.quantity));
  };
  // Precio de la variante en la moneda de la tienda; en otra moneda lo convierte Shopify.
  const price = line.kind === 'variant' && line.priceOverride !== null ? line.priceOverride : line.price;
  const unit = line.kind === 'custom' || props.currency === props.shopCurrency ? money(price, line.kind === 'custom' ? props.currency : props.shopCurrency) : null;
  return (
    <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', py: 1.25, borderTop: 1, borderColor: 'divider', flexWrap: { xs: 'wrap', sm: 'nowrap' }, rowGap: 1 }}>
      <Box sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: 1, border: 1, borderColor: 'divider', overflow: 'hidden', display: 'grid', placeItems: 'center' }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- miniatura del CDN de Shopify */}
        {line.kind === 'variant' && line.image ? <img src={line.image} alt="" width={40} height={40} style={{ objectFit: 'cover' }} /> : <ImageOutlinedIcon fontSize="small" sx={{ color: 'text.disabled' }} />}
      </Box>
      <Box sx={{ flex: 1, minWidth: 140 }}>
        <Typography variant="body2" sx={{ fontWeight: 500 }}>
          {title}
        </Typography>
        <Stack direction="row" sx={{ gap: 0.5, flexWrap: 'wrap', mt: 0.25, alignItems: 'center' }}>
          {line.kind === 'variant' && line.variantTitle && <Chip size="small" label={line.variantTitle} />}
          {line.kind === 'custom' && <Chip size="small" variant="outlined" label="Personalizado" />}
          {unit && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {unit}
            </Typography>
          )}
          {line.discount && (
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {`Descuento ${line.discount.type === 'PERCENTAGE' ? `${line.discount.value} %` : money(line.discount.value, props.currency)}${line.discount.reason ? ` (${line.discount.reason})` : ''}`}
            </Typography>
          )}
          {line.kind === 'variant' && line.available !== null && line.available < line.quantity && (
            <Typography variant="caption" sx={{ color: 'warning.main' }}>
              {line.available <= 0 ? 'Sin inventario' : `Solo hay ${line.available}`}
            </Typography>
          )}
        </Stack>
      </Box>
      <TextField
        size="small"
        type="number"
        value={qty}
        onChange={(e) => setQty(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && commit((e.target as HTMLInputElement).value)}
        sx={{ width: 90 }}
        slotProps={{ htmlInput: { min: 1, max: 100000, 'aria-label': `Cantidad de ${title}` } }}
      />
      <Typography variant="body2" sx={{ width: 100, textAlign: 'right', whiteSpace: 'nowrap' }}>
        {props.total !== null ? money(props.total, props.currency) : '…'}
      </Typography>
      <IconButton size="small" aria-label={`Quitar ${title}`} onClick={props.onRemove}>
        <CloseIcon fontSize="small" />
      </IconButton>
    </Stack>
  );
}

function CustomerSearch({ tenant, shopId, onPick }: { tenant: string; shopId: number; onPick: (c: OrderLookupCustomer) => void }) {
  const [input, setInput] = useState('');
  const [options, setOptions] = useState<OrderLookupCustomer[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const request = useRef(0);
  useEffect(() => {
    if (!open) return;
    const id = ++request.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await lookupOrderItems(tenant, shopId, 'customers', input);
        if (id === request.current) setOptions(res.customers);
      } catch {
        if (id === request.current) setOptions([]);
      } finally {
        if (id === request.current) setLoading(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [open, input, tenant, shopId]);
  return (
    <Autocomplete
      open={open}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
      options={options}
      loading={loading}
      filterOptions={(x) => x}
      getOptionLabel={(c) => c.name}
      isOptionEqualToValue={(a, b) => a.id === b.id}
      value={null}
      inputValue={input}
      onInputChange={(_, v) => setInput(v)}
      onChange={(_, c) => c && onPick(c)}
      noOptionsText={input ? 'No hay clientes con ese nombre' : 'Escribe para buscar'}
      loadingText="Buscando…"
      size="small"
      renderOption={(props, c) => (
        <li {...props} key={c.id}>
          <Box>
            <Typography variant="body2">{c.name}</Typography>
            <Typography variant="caption" sx={{ color: 'text.secondary' }}>
              {c.email ?? c.phone ?? 'Sin contacto'}
            </Typography>
          </Box>
        </li>
      )}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder="Busca un cliente"
          slotProps={{
            ...params.slotProps,
            htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Buscar cliente', maxLength: 100 },
          }}
        />
      )}
    />
  );
}

function CustomerCard({ customer, company, onRemove }: { customer: OrderLookupCustomer; company?: string | null; onRemove: () => void }) {
  return (
    <Stack spacing={1}>
      <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {customer.name}
          </Typography>
          {company && <Typography variant="body2">{company}</Typography>}
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            {customer.ordersCount === 1 ? '1 pedido' : `${customer.ordersCount} pedidos`}
          </Typography>
        </Box>
        <IconButton size="small" aria-label="Quitar cliente" onClick={onRemove}>
          <CloseIcon fontSize="small" />
        </IconButton>
      </Stack>
      {(customer.email || customer.phone) && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
          {customer.email ?? customer.phone}
        </Typography>
      )}
      <Box>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Dirección de envío
        </Typography>
        {customer.address ? (
          customer.address.map((l, i) => (
            <Typography key={i} variant="body2">
              {l}
            </Typography>
          ))
        ) : (
          <Typography variant="body2">Sin dirección predeterminada</Typography>
        )}
      </Box>
    </Stack>
  );
}

const WEIGHT_UNITS: { value: WeightUnit; label: string }[] = [
  { value: 'KILOGRAMS', label: 'kg' },
  { value: 'GRAMS', label: 'g' },
  { value: 'POUNDS', label: 'lb' },
  { value: 'OUNCES', label: 'oz' },
];

function CustomItemDialog({ currency, onCancel, onAdd }: { currency: string; onCancel: () => void; onAdd: (line: DraftLine) => void }) {
  const [title, setTitle] = useState('');
  const [price, setPrice] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [taxable, setTaxable] = useState(true);
  const [physical, setPhysical] = useState(true);
  const [weight, setWeight] = useState('0');
  const [unit, setUnit] = useState<WeightUnit>('KILOGRAMS');
  const [tried, setTried] = useState(false);
  const priceValue = parsePrice(price);
  const qty = Math.round(Number(quantity));
  const qtyOk = Number.isFinite(qty) && qty >= 1 && qty <= 100_000;
  const weightValue = parsePrice(weight);
  const valid = title.trim() !== '' && priceValue !== null && qtyOk && (!physical || weightValue !== null);
  const submit = () => {
    setTried(true);
    if (!valid) return;
    onAdd({
      key: lineKey(),
      kind: 'custom',
      title: title.trim(),
      price: priceValue!,
      quantity: qty,
      taxable,
      requiresShipping: physical,
      weight: physical && weightValue ? { value: weightValue, unit } : null,
      discount: null,
    });
  };
  return (
    <Dialog open onClose={onCancel} maxWidth="sm" fullWidth>
      <DialogTitle>Agregar artículo personalizado</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              label="Nombre del artículo"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
              sx={{ flex: 2 }}
              error={tried && !title.trim()}
              helperText={tried && !title.trim() ? 'Escribe el nombre' : undefined}
              slotProps={{ htmlInput: { maxLength: 255 } }}
            />
            <TextField
              label="Precio"
              value={price}
              placeholder="0,00"
              onChange={(e) => setPrice(e.target.value)}
              sx={{ flex: 1 }}
              error={tried && priceValue === null}
              helperText={tried && priceValue === null ? 'Precio no válido' : undefined}
              slotProps={{ htmlInput: { inputMode: 'decimal' }, input: { endAdornment: <InputAdornment position="end">{currency}</InputAdornment> } }}
            />
            <TextField
              label="Cantidad"
              type="number"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              sx={{ flex: 1 }}
              error={tried && !qtyOk}
              slotProps={{ htmlInput: { min: 1, max: 100000 } }}
            />
          </Stack>
          <Stack>
            <FormControlLabel control={<Checkbox checked={taxable} onChange={(e) => setTaxable(e.target.checked)} />} label="El artículo está sujeto a impuestos" />
            <FormControlLabel control={<Checkbox checked={physical} onChange={(e) => setPhysical(e.target.checked)} />} label="El artículo es un producto físico" />
          </Stack>
          {physical && (
            <Stack direction="row" spacing={1}>
              <TextField
                label="Peso del artículo (opcional)"
                value={weight}
                onChange={(e) => setWeight(e.target.value)}
                error={tried && weightValue === null}
                helperText="Se utiliza para calcular las tarifas de envío con precisión"
                sx={{ flex: 1 }}
                slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              />
              <TextField select label="Unidad" value={unit} onChange={(e) => setUnit(e.target.value as WeightUnit)} sx={{ width: 100 }}>
                {WEIGHT_UNITS.map((u) => (
                  <MenuItem key={u.value} value={u.value}>
                    {u.label}
                  </MenuItem>
                ))}
              </TextField>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel}>Cancelar</Button>
        <Button variant="contained" onClick={submit} disabled={tried && !valid}>
          Agregar artículo
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function DiscountDialog({ currency, value, onCancel, onSave }: { currency: string; value: DraftState['discount']; onCancel: () => void; onSave: (d: DraftState['discount']) => void }) {
  const [type, setType] = useState<'PERCENTAGE' | 'FIXED_AMOUNT'>(value?.type ?? 'PERCENTAGE');
  const [amount, setAmount] = useState(value ? String(value.value) : '');
  const [reason, setReason] = useState(value?.reason ?? '');
  const n = parsePrice(amount);
  const valid = n !== null && n > 0 && (type === 'FIXED_AMOUNT' || n <= 100);
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>Agregar descuento</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <ToggleButtonGroup exclusive size="small" value={type} onChange={(_, v) => v && setType(v)} aria-label="Tipo de descuento">
            <ToggleButton value="PERCENTAGE">Porcentaje</ToggleButton>
            <ToggleButton value="FIXED_AMOUNT">Monto fijo</ToggleButton>
          </ToggleButtonGroup>
          <TextField
            label="Valor"
            value={amount}
            autoFocus
            onChange={(e) => setAmount(e.target.value)}
            error={amount !== '' && !valid}
            helperText={amount !== '' && !valid ? (type === 'PERCENTAGE' ? 'Entre 0 y 100' : 'Monto no válido') : undefined}
            slotProps={{ htmlInput: { inputMode: 'decimal' }, input: { endAdornment: <InputAdornment position="end">{type === 'PERCENTAGE' ? '%' : currency}</InputAdornment> } }}
          />
          <TextField label="Motivo" value={reason} onChange={(e) => setReason(e.target.value)} helperText="Lo ve el cliente en la factura" slotProps={{ htmlInput: { maxLength: 255 } }} />
        </Stack>
      </DialogContent>
      <DialogActions>
        {value && (
          <Button color="error" onClick={() => onSave(null)} sx={{ mr: 'auto' }}>
            Quitar
          </Button>
        )}
        <Button onClick={onCancel}>Cancelar</Button>
        <Button variant="contained" disabled={!valid} onClick={() => onSave({ type, value: n!, reason: reason.trim() })}>
          Aplicar
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ShippingDialog({ currency, value, onCancel, onSave }: { currency: string; value: DraftState['shipping']; onCancel: () => void; onSave: (s: DraftState['shipping']) => void }) {
  const [title, setTitle] = useState(value?.title ?? '');
  const [price, setPrice] = useState(value ? String(value.price) : '');
  const n = parsePrice(price);
  const valid = title.trim() !== '' && n !== null;
  return (
    <Dialog open onClose={onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>Agregar envío o entrega</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <TextField label="Nombre de la tarifa" placeholder="Envío estándar" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} slotProps={{ htmlInput: { maxLength: 255 } }} />
          <TextField
            label="Precio"
            value={price}
            placeholder="0,00"
            onChange={(e) => setPrice(e.target.value)}
            error={price !== '' && n === null}
            slotProps={{ htmlInput: { inputMode: 'decimal' }, input: { endAdornment: <InputAdornment position="end">{currency}</InputAdornment> } }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        {value && (
          <Button color="error" onClick={() => onSave(null)} sx={{ mr: 'auto' }}>
            Quitar
          </Button>
        )}
        <Button onClick={onCancel}>Cancelar</Button>
        <Button variant="contained" disabled={!valid} onClick={() => onSave({ title: title.trim(), price: n! })}>
          Aplicar
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function TermsDialog({ busy, error, onCancel, onConfirm }: { busy: boolean; error: string | null; onCancel: () => void; onConfirm: (t: OrderPaymentTerms) => void }) {
  const [terms, setTerms] = useState<OrderPaymentTerms>('RECEIPT');
  return (
    <Dialog open onClose={busy ? undefined : onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>Crear con el pago pendiente</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 0.5 }}>
          <Typography variant="body2" sx={{ color: 'text.secondary' }}>
            El pedido se crea en Shopify y queda con el pago pendiente hasta que lo marques como pagado.
          </Typography>
          <TextField select label="Vencimiento del pago" value={terms} onChange={(e) => setTerms(e.target.value as OrderPaymentTerms)}>
            {ORDER_PAYMENT_TERMS.map((t) => (
              <MenuItem key={t} value={t}>
                {ORDER_PAYMENT_TERMS_LABELS[t]}
              </MenuItem>
            ))}
          </TextField>
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onCancel} disabled={busy}>
          Cancelar
        </Button>
        <Button variant="contained" loading={busy} onClick={() => onConfirm(terms)}>
          Crear pedido
        </Button>
      </DialogActions>
    </Dialog>
  );
}
