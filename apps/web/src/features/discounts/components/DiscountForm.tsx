'use client';

import {
  DISCOUNT_PURCHASE_TYPE_LABELS,
  DISCOUNT_PURCHASE_TYPES,
  DISCOUNT_TYPE_LABELS,
  type DiscountPurchaseType,
  type DiscountResponse,
  type ShopOptionResponse,
} from '@erp/contracts';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import MoreHorizIcon from '@mui/icons-material/MoreHoriz';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import InputAdornment from '@mui/material/InputAdornment';
import Link from '@mui/material/Link';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useMemo, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import LinkButton from '@/components/ui/LinkButton';
import UnsavedChangesBar from '@/components/ui/UnsavedChangesBar';
import { allCountries, countryName } from '@/lib/countries';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { bulkDiscounts, createDiscount, updateDiscount } from '../api/discounts.api';
import { combinesText, DiscountStatusChip, DiscountTypeIcon } from '../discount-labels';
import {
  type DiscountDraft,
  draftFrom,
  type EditableType,
  errorAt,
  type ItemsDraft,
  newDraft,
  offsetLabel,
  randomCode,
  toInput,
  validate,
  zonedParts,
} from '../discount-form-state';
import { discountDetails, moneyText } from '../discount-summary';
import TargetPicker from './TargetPicker';

export type ShopChoice = Pick<ShopOptionResponse, 'id' | 'name' | 'currencyCode' | 'ianaTimezone' | 'myshopifyDomain'>;

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/marketing/discounts */
  listPath: string;
  /** null = nuevo (del tipo `newType`). */
  discount: DiscountResponse | null;
  newType?: EditableType;
  /** Tiendas conectadas donde se puede crear. */
  shops: ShopChoice[];
  /** Tienda elegida arriba; null = "Todas las tiendas" (se elige en el formulario). */
  fixedShopId: number | null;
  canWrite: boolean;
  /** algo.myshopify.com de la tienda del descuento (enlace "Ver en Shopify"). */
  myshopifyDomain?: string | null;
};

const CLASS_LABEL: Record<EditableType, string> = {
  PRODUCT: 'Descuento de producto',
  BXGY: 'Descuento de producto',
  ORDER: 'Descuento de pedido',
  SHIPPING: 'Descuento de envío',
};

/** Crear o editar un descuento, como en Shopify. Se guarda directamente en la tienda. */
export default function DiscountForm({ tenant, listPath, discount, newType = 'PRODUCT', shops, fixedShopId, canWrite, myshopifyDomain }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const editing = !!discount;
  const [shopId, setShopId] = useState<number | null>(discount?.shop.id ?? fixedShopId ?? shops[0]?.id ?? null);
  const shop = discount ? { currencyCode: discount.shop.currency, ianaTimezone: discount.shop.timezone } : shops.find((s) => s.id === shopId);
  const timeZone = shop?.ianaTimezone ?? 'UTC';
  const currency = shop?.currencyCode ?? 'USD';
  const initial = useMemo(
    () => (discount ? draftFrom(discount.discount, discount.shop.timezone ?? 'UTC') : newDraft(newType, timeZone)),
    // El borrador inicial no cambia al elegir otra tienda (solo cambia la zona de las fechas).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [discount, newType],
  );
  const [d, setDraft] = useState<DiscountDraft>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [today] = useState(() => zonedParts(new Date().toISOString(), timeZone).date);

  const readOnly = !canWrite || (editing && !discount.editable);
  const off = saving || readOnly;
  const dirty = JSON.stringify(d) !== JSON.stringify(initial) || (!editing && shopId !== (fixedShopId ?? shops[0]?.id ?? null));
  const type = d.type;

  const set = (patch: Partial<DiscountDraft>) => {
    setDraft((x) => ({ ...x, ...patch }));
    if (Object.keys(errors).length) setErrors({});
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (readOnly) return;
    const found = validate(d, timeZone);
    if (!shopId) found.shop = 'Elige la tienda';
    if (Object.keys(found).length) {
      setErrors(found);
      setError('Revisa los campos marcados');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const input = toInput(d, timeZone);
      if (editing) {
        await updateDiscount(tenant, discount.id, { discount: input });
        notify('Descuento guardado');
        router.refresh();
      } else {
        const created = await createDiscount(tenant, { shopId: shopId!, discount: input });
        notify('Descuento creado');
        router.push(`${listPath}/${created.id}`);
      }
    } catch (e) {
      if (e instanceof ApiError) {
        setErrors(Object.fromEntries(Object.entries(e.fieldErrors).map(([k, v]) => [k.replace(/^discount\./, ''), v])));
        setError(e.message);
      } else setError('No se pudo guardar el descuento');
    } finally {
      setSaving(false);
    }
  };

  const act = async (action: 'ACTIVATE' | 'DEACTIVATE' | 'DELETE') => {
    if (!discount) return;
    setBusy(true);
    setMenu(null);
    try {
      const { failed } = await bulkDiscounts(tenant, { action, ids: [discount.id] });
      if (failed.length) throw new ApiError(400, failed[0]!.message);
      notify(action === 'DELETE' ? 'Descuento eliminado' : action === 'ACTIVATE' ? 'Descuento activado' : 'Descuento desactivado');
      if (action === 'DELETE') router.push(listPath);
      else router.refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo completar la acción');
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  };

  const err = (...paths: string[]) => errorAt(errors, ...paths);
  const heading = editing ? (d.method === 'CODE' ? d.code : d.title) || 'Descuento' : 'Crear descuento';
  const adminUrl = discount && myshopifyDomain ? `https://admin.shopify.com/store/${myshopifyDomain.replace('.myshopify.com', '')}/discounts/${discount.id.split(/-[ca]/)[1]}` : null;

  return (
    <Box component="form" onSubmit={(e) => void submit(e)} noValidate sx={{ maxWidth: 1100, mx: 'auto', width: '100%' }}>
      <UnsavedChangesBar open={dirty && !readOnly} label={editing ? 'Descuento sin guardar' : 'Descuento nuevo sin guardar'} saving={saving} onDiscard={() => (editing ? setDraft(initial) : router.push(listPath))} />
      <Stack spacing={3}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <LinkButton href={listPath} aria-label="Volver a descuentos" variant="outlined" sx={{ minWidth: 0, px: 1, borderRadius: 2 }}>
            <ArrowBackIcon fontSize="small" />
          </LinkButton>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>
            {heading}
          </Typography>
          {discount && <DiscountStatusChip status={discount.status} />}
          <Box sx={{ flex: 1 }} />
          {discount && (
            <>
              <Button variant="outlined" endIcon={<MoreHorizIcon />} onClick={(e) => setMenu(e.currentTarget)} disabled={busy} aria-haspopup="menu">
                Más acciones
              </Button>
              <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
                {canWrite && discount.status !== 'EXPIRED' && <MenuItem onClick={() => void act('DEACTIVATE')}>Desactivar descuento</MenuItem>}
                {canWrite && discount.status === 'EXPIRED' && <MenuItem onClick={() => void act('ACTIVATE')}>Activar descuento</MenuItem>}
                {adminUrl && (
                  <MenuItem component="a" href={adminUrl} target="_blank" rel="noopener" onClick={() => setMenu(null)}>
                    Ver en Shopify <OpenInNewIcon fontSize="inherit" sx={{ ml: 1 }} />
                  </MenuItem>
                )}
                {canWrite && (
                  <MenuItem
                    onClick={() => {
                      setMenu(null);
                      setConfirmDelete(true);
                    }}
                    sx={{ color: 'error.main' }}
                  >
                    Eliminar descuento
                  </MenuItem>
                )}
              </Menu>
            </>
          )}
        </Stack>

        {discount && !discount.editable && (
          <Alert severity="info">Este descuento lo creó una app de la tienda: solo se puede editar desde esa app. Aquí puedes ver su resumen, activarlo, desactivarlo o eliminarlo.</Alert>
        )}
        {discount?.discount.eligibility.kind === 'OTHER' && discount.editable && (
          <Alert severity="info">Este descuento está limitado a mercados u otra condición que el ERP no edita: se conserva tal como está en Shopify.</Alert>
        )}
        {error && (
          <Alert severity="error" onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) 300px' }, alignItems: 'start' }}>
          <Stack spacing={3} sx={{ minWidth: 0 }}>
            {(!discount || discount.editable) && (
              <>
                <Card title={DISCOUNT_TYPE_LABELS[type].label}>
                  <Stack spacing={2}>
                    {!editing && !fixedShopId && (
                      <TextField
                        select
                        size="small"
                        label="Tienda"
                        value={shopId ?? ''}
                        onChange={(e) => {
                          setShopId(Number(e.target.value));
                          // Productos, clientes y segmentos son de una tienda: al cambiarla se vacían.
                          set({ items: emptyLike(d.items), buysItems: emptyLike(d.buysItems), getsItems: emptyLike(d.getsItems), segments: [], customers: [] });
                        }}
                        error={!!errors.shop}
                        helperText={errors.shop ?? 'El descuento se crea en esta tienda de Shopify.'}
                        disabled={off}
                      >
                        {shops.map((s) => (
                          <MenuItem key={s.id} value={s.id}>
                            {s.name}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                    {!editing && (
                      <Box>
                        <Typography variant="body2" sx={{ mb: 0.75 }}>
                          Método
                        </Typography>
                        <ToggleButtonGroup
                          exclusive
                          size="small"
                          value={d.method}
                          onChange={(_, v) => v && set({ method: v })}
                          disabled={off}
                          aria-label="Método"
                        >
                          <ToggleButton value="CODE" sx={{ textTransform: 'none' }}>
                            Código de descuento
                          </ToggleButton>
                          <ToggleButton value="AUTOMATIC" sx={{ textTransform: 'none' }}>
                            Descuento automático
                          </ToggleButton>
                        </ToggleButtonGroup>
                      </Box>
                    )}
                    {d.method === 'CODE' ? (
                      <Box>
                        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                          <Typography component="label" htmlFor="discount-code" variant="body2">
                            Código de descuento
                          </Typography>
                          {!off && (
                            <Link component="button" type="button" variant="body2" onClick={() => set({ code: randomCode() })}>
                              Generar código aleatorio
                            </Link>
                          )}
                        </Stack>
                        <TextField
                          id="discount-code"
                          size="small"
                          fullWidth
                          value={d.code}
                          onChange={(e) => set({ code: e.target.value.toUpperCase() })}
                          error={!!err('code')}
                          helperText={err('code') ?? 'Los clientes deben introducir este código en el pago.'}
                          disabled={off}
                          slotProps={{ htmlInput: { maxLength: 255, 'aria-label': 'Código de descuento' } }}
                          sx={{ mt: 0.5 }}
                        />
                      </Box>
                    ) : (
                      <TextField
                        size="small"
                        label="Título"
                        fullWidth
                        value={d.title}
                        onChange={(e) => set({ title: e.target.value })}
                        error={!!err('title')}
                        helperText={err('title') ?? 'Los clientes verán esto en su carrito y en el pago.'}
                        disabled={off}
                        slotProps={{ htmlInput: { maxLength: 255 } }}
                      />
                    )}
                  </Stack>
                </Card>

                {(type === 'PRODUCT' || type === 'ORDER') && (
                  <Card title="Valor del descuento">
                    <Stack spacing={2}>
                      <ValueFields d={d} set={set} currency={currency} off={off} error={err('details.value')} />
                      {type === 'PRODUCT' && (
                        <>
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                            <TargetSelect label="Se aplica a" value={d.items} onChange={(items) => set({ items })} off={off} />
                            <PurchaseSelect value={d.purchaseType} onChange={(purchaseType) => set({ purchaseType })} off={off} />
                          </Stack>
                          <ItemsPicker tenant={tenant} shopId={shopId} value={d.items} onChange={(items) => set({ items })} off={off} error={err('details.items')} />
                        </>
                      )}
                    </Stack>
                  </Card>
                )}

                {type === 'BXGY' && <BxgyCard tenant={tenant} shopId={shopId} d={d} set={set} currency={currency} off={off} err={err} />}

                {type === 'SHIPPING' && <ShippingCard d={d} set={set} currency={currency} off={off} err={err} />}

                <Card title="Elegibilidad">
                  <Stack spacing={2}>
                    <TextField
                      select
                      size="small"
                      fullWidth
                      value={d.eligibility}
                      onChange={(e) => set({ eligibility: e.target.value as DiscountDraft['eligibility'] })}
                      disabled={off}
                      slotProps={{ htmlInput: { 'aria-label': 'Elegibilidad' } }}
                    >
                      <MenuItem value="ALL">Todos los clientes</MenuItem>
                      <MenuItem value="SEGMENTS">Segmentos de clientes específicos</MenuItem>
                      <MenuItem value="CUSTOMERS">Clientes específicos</MenuItem>
                      {d.eligibility === 'OTHER' && <MenuItem value="OTHER">Mercados u otra condición (sin cambios)</MenuItem>}
                    </TextField>
                    {d.eligibility === 'SEGMENTS' && (
                      <TargetPicker tenant={tenant} shopId={shopId} kind="segments" value={d.segments} onChange={(segments) => set({ segments })} disabled={off} error={err('eligibility')} />
                    )}
                    {d.eligibility === 'CUSTOMERS' && (
                      <TargetPicker tenant={tenant} shopId={shopId} kind="customers" value={d.customers} onChange={(customers) => set({ customers })} disabled={off} error={err('eligibility')} />
                    )}
                  </Stack>
                </Card>

                {type !== 'BXGY' && (
                  <Card title="Requisitos mínimos de compra">
                    <RadioGroup value={d.minimumKind} onChange={(e) => set({ minimumKind: e.target.value as DiscountDraft['minimumKind'], minimum: '' })} aria-label="Requisitos mínimos de compra">
                      <FormControlLabel value="NONE" control={<Radio size="small" />} label="Sin requisitos mínimos" disabled={off} />
                      <FormControlLabel value="SUBTOTAL" control={<Radio size="small" />} label={`Monto mínimo de compra (${symbol(currency)})`} disabled={off} />
                      {d.minimumKind === 'SUBTOTAL' && (
                        <NumberField label="Monto mínimo" value={d.minimum} onChange={(minimum) => set({ minimum })} unit={symbol(currency)} prefix off={off} error={err('details.minimum')} />
                      )}
                      <FormControlLabel value="QUANTITY" control={<Radio size="small" />} label="Cantidad mínima de artículos" disabled={off} />
                      {d.minimumKind === 'QUANTITY' && (
                        <NumberField label="Cantidad mínima" value={d.minimum} onChange={(minimum) => set({ minimum })} integer off={off} error={err('details.minimum')} />
                      )}
                    </RadioGroup>
                  </Card>
                )}

                {d.method === 'CODE' && (
                  <Card title="Usos máximos del descuento">
                    <Stack>
                      <FormControlLabel
                        control={<Checkbox size="small" checked={d.usageLimitEnabled} onChange={(e) => set({ usageLimitEnabled: e.target.checked })} />}
                        label="Limitar el número total de veces que se puede usar este descuento"
                        disabled={off}
                      />
                      {d.usageLimitEnabled && (
                        <NumberField label="Usos en total" value={d.usageLimit} onChange={(usageLimit) => set({ usageLimit })} integer off={off} error={err('usageLimit')} />
                      )}
                      <FormControlLabel
                        control={<Checkbox size="small" checked={d.oncePerCustomer} onChange={(e) => set({ oncePerCustomer: e.target.checked })} />}
                        label="Limitar a un uso por cliente"
                        disabled={off}
                      />
                      <FormHelperText sx={{ mt: -0.5, ml: 4 }}>Se controla mediante el correo electrónico o el número de teléfono que se usa en el pago.</FormHelperText>
                    </Stack>
                  </Card>
                )}

                <Card title="Combinaciones">
                  <Typography variant="body2" sx={{ mb: 1 }}>
                    {combinesText(d.combinesWith, heading === 'Crear descuento' ? 'Este descuento' : heading)}
                  </Typography>
                  <Stack>
                    {(
                      [
                        ['product', 'Descuentos de productos'],
                        ['order', 'Descuentos de pedidos'],
                        ['shipping', 'Descuentos de envío'],
                      ] as const
                    ).map(([key, label]) => (
                      <FormControlLabel
                        key={key}
                        control={<Checkbox size="small" checked={d.combinesWith[key]} onChange={(e) => set({ combinesWith: { ...d.combinesWith, [key]: e.target.checked } })} />}
                        label={label}
                        disabled={off}
                      />
                    ))}
                  </Stack>
                </Card>

                <Card title="Programación">
                  <Stack spacing={1.5}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: { sm: 'flex-start' } }}>
                      <DateTimeFields
                        label="Inicio"
                        date={d.startDate}
                        time={d.startTime}
                        onChange={(startDate, startTime) => set({ startDate, startTime })}
                        zone={offsetLabel(timeZone)}
                        off={off}
                        error={err('startsAt')}
                      />
                      {d.endEnabled && (
                        <>
                          <ArrowForwardIcon sx={{ color: 'text.secondary', alignSelf: 'center', display: { xs: 'none', sm: 'block' } }} />
                          <DateTimeFields
                            label="Finalización"
                            date={d.endDate}
                            time={d.endTime}
                            onChange={(endDate, endTime) => set({ endDate, endTime })}
                            zone={offsetLabel(timeZone)}
                            off={off}
                            error={err('endsAt')}
                          />
                        </>
                      )}
                    </Stack>
                    <Box>
                      <Button
                        size="small"
                        variant="outlined"
                        disabled={off}
                        onClick={() => set(d.endEnabled ? { endEnabled: false, endDate: '', endTime: '' } : { endEnabled: true, endDate: d.startDate, endTime: '23:59' })}
                      >
                        {d.endEnabled ? 'Quitar fecha de finalización' : '+ Establecer fecha de finalización'}
                      </Button>
                    </Box>
                  </Stack>
                </Card>
              </>
            )}
          </Stack>

          <Stack spacing={2} component="aside" aria-label="Resumen">
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>
                {(d.method === 'CODE' ? d.code : d.title) || (d.method === 'CODE' ? 'Aún no hay código de descuento' : 'Aún no hay título')}
              </Typography>
              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                {d.method === 'CODE' ? 'Código' : 'Automático'}
              </Typography>
              <Divider sx={{ my: 2 }} />
              <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                Tipo
              </Typography>
              <Typography variant="body2" sx={{ mt: 0.5 }}>
                {discount && !discount.editable ? DISCOUNT_TYPE_LABELS.APP.label : DISCOUNT_TYPE_LABELS[type].label}
              </Typography>
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mt: 0.5 }}>
                <DiscountTypeIcon type={discount && !discount.editable ? 'APP' : type} />
                <Typography variant="body2">{discount && !discount.editable ? discount.summary : CLASS_LABEL[type]}</Typography>
              </Stack>
              {(!discount || discount.editable) && (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Detalles
                  </Typography>
                  <Box component="ul" sx={{ pl: 2.5, my: 0.5, '& li': { typography: 'body2', mb: 0.5 } }}>
                    {discountDetails(d, currency, today).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </Box>
                </>
              )}
              {discount && (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    Rendimiento
                  </Typography>
                  <Box component="ul" sx={{ pl: 2.5, my: 0.5, '& li': { typography: 'body2', mb: 0.5 } }}>
                    <li>
                      {discount.usageCount} {discount.usageCount === 1 ? 'uso' : 'usos'}
                    </li>
                    {discount.totalSales && <li>{moneyText(discount.totalSales.amount, discount.totalSales.currency)} en ventas</li>}
                  </Box>
                </>
              )}
            </Paper>
            <Paper variant="outlined" sx={{ p: 2.5 }}>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
                Etiquetas
              </Typography>
              <Autocomplete
                multiple
                freeSolo
                options={[]}
                value={d.tags}
                onChange={(_, tags) => set({ tags: [...new Set(tags.map((t) => t.trim()).filter(Boolean))] })}
                disabled={off}
                renderValue={(value, getItemProps) => value.map((tag, index) => <Chip size="small" label={tag} {...getItemProps({ index })} key={tag} />)}
                renderInput={(params) => <TextField {...params} size="small" label="Etiquetas" placeholder={d.tags.length ? '' : 'Agregar etiquetas'} />}
              />
              <FormHelperText>Escribe y pulsa Enter para agregar.</FormHelperText>
            </Paper>
          </Stack>
        </Box>

        {!readOnly && (
          <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', pb: 4 }}>
            <LinkButton href={listPath} variant="outlined" disabled={saving}>
              {editing ? 'Volver' : 'Cancelar'}
            </LinkButton>
            <Button type="submit" variant="contained" loading={saving} disabled={editing && !dirty}>
              Guardar
            </Button>
          </Stack>
        )}
      </Stack>

      <ConfirmDialog
        item={confirmDelete ? discount : null}
        title={() => '¿Eliminar este descuento?'}
        description={() => 'Se eliminará en Shopify y los clientes ya no podrán usarlo. Esta acción no se puede deshacer.'}
        confirmLabel="Eliminar"
        busy={busy}
        onConfirm={() => void act('DELETE')}
        onCancel={() => setConfirmDelete(false)}
      />
    </Box>
  );
}

// ---------- piezas ----------

type Set = (patch: Partial<DiscountDraft>) => void;
type Err = (...paths: string[]) => string | undefined;

const emptyLike = (i: ItemsDraft): ItemsDraft => ({ target: i.target, products: [], collections: [] });

function symbol(currency: string): string {
  return (
    new Intl.NumberFormat('es', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' }).formatToParts(0).find((p) => p.type === 'currency')?.value ?? currency
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" aria-label={title}>
      <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1 }}>
        {title}
      </Typography>
      <Paper variant="outlined" sx={{ p: 2.5 }}>
        {children}
      </Paper>
    </Box>
  );
}

function NumberField({
  label,
  value,
  onChange,
  unit,
  prefix,
  integer,
  off,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: string;
  prefix?: boolean;
  integer?: boolean;
  off: boolean;
  error?: string;
}) {
  const adornment = unit ? <InputAdornment position={prefix ? 'start' : 'end'}>{unit}</InputAdornment> : undefined;
  return (
    <TextField
      size="small"
      label={label}
      value={value}
      onChange={(e) => onChange(e.target.value.replace(integer ? /[^\d]/g : /[^\d.,]/g, ''))}
      error={!!error}
      helperText={error}
      disabled={off}
      sx={{ maxWidth: 220, my: 0.5 }}
      slotProps={{ htmlInput: { inputMode: integer ? 'numeric' : 'decimal' }, input: prefix ? { startAdornment: adornment } : { endAdornment: adornment } }}
    />
  );
}

function ValueFields({ d, set, currency, off, error }: { d: DiscountDraft; set: Set; currency: string; off: boolean; error?: string }) {
  return (
    <Stack spacing={1}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          select
          size="small"
          value={d.valueKind}
          onChange={(e) => set({ valueKind: e.target.value as DiscountDraft['valueKind'] })}
          disabled={off}
          sx={{ flex: 1 }}
          slotProps={{ htmlInput: { 'aria-label': 'Tipo de valor' } }}
        >
          <MenuItem value="PERCENTAGE">Porcentaje</MenuItem>
          <MenuItem value="AMOUNT">Monto fijo</MenuItem>
        </TextField>
        <TextField
          size="small"
          value={d.value}
          onChange={(e) => set({ value: e.target.value.replace(/[^\d.,]/g, '') })}
          error={!!error}
          helperText={error}
          disabled={off}
          sx={{ flex: 1 }}
          slotProps={{
            htmlInput: { inputMode: 'decimal', 'aria-label': d.valueKind === 'PERCENTAGE' ? 'Porcentaje de descuento' : 'Monto de descuento' },
            input:
              d.valueKind === 'PERCENTAGE'
                ? { endAdornment: <InputAdornment position="end">%</InputAdornment> }
                : { startAdornment: <InputAdornment position="start">{symbol(currency)}</InputAdornment> },
          }}
        />
      </Stack>
      {d.type === 'PRODUCT' && d.valueKind === 'AMOUNT' && (
        <FormControlLabel
          control={<Checkbox size="small" checked={d.oncePerOrder} onChange={(e) => set({ oncePerOrder: e.target.checked })} />}
          label="Aplicar el descuento solo una vez por pedido"
          disabled={off}
        />
      )}
    </Stack>
  );
}

function TargetSelect({ label, value, onChange, off }: { label: string; value: ItemsDraft; onChange: (v: ItemsDraft) => void; off: boolean }) {
  return (
    <TextField
      select
      size="small"
      label={label}
      value={value.target}
      onChange={(e) => onChange({ ...value, target: e.target.value as ItemsDraft['target'] })}
      disabled={off}
      sx={{ flex: 1 }}
    >
      <MenuItem value="COLLECTIONS">Colecciones específicas</MenuItem>
      <MenuItem value="PRODUCTS">Productos específicos</MenuItem>
    </TextField>
  );
}

function PurchaseSelect({ value, onChange, off }: { value: DiscountPurchaseType; onChange: (v: DiscountPurchaseType) => void; off: boolean }) {
  return (
    <TextField select size="small" label="Tipo de compra" value={value} onChange={(e) => onChange(e.target.value as DiscountPurchaseType)} disabled={off} sx={{ flex: 1 }}>
      {DISCOUNT_PURCHASE_TYPES.map((p) => (
        <MenuItem key={p} value={p}>
          {DISCOUNT_PURCHASE_TYPE_LABELS[p]}
        </MenuItem>
      ))}
    </TextField>
  );
}

function ItemsPicker({ tenant, shopId, value, onChange, off, error }: { tenant: string; shopId: number | null; value: ItemsDraft; onChange: (v: ItemsDraft) => void; off: boolean; error?: string }) {
  return value.target === 'PRODUCTS' ? (
    <TargetPicker tenant={tenant} shopId={shopId} kind="products" value={value.products} onChange={(products) => onChange({ ...value, products })} disabled={off} error={error} />
  ) : (
    <TargetPicker tenant={tenant} shopId={shopId} kind="collections" value={value.collections} onChange={(collections) => onChange({ ...value, collections })} disabled={off} error={error} />
  );
}

function BxgyCard({ tenant, shopId, d, set, currency, off, err }: { tenant: string; shopId: number | null; d: DiscountDraft; set: Set; currency: string; off: boolean; err: Err }) {
  return (
    <Card title="Valor del descuento">
      <Stack spacing={2}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          El cliente compra
        </Typography>
        <RadioGroup value={d.buysKind} onChange={(e) => set({ buysKind: e.target.value as DiscountDraft['buysKind'] })} aria-label="El cliente compra">
          <FormControlLabel value="QUANTITY" control={<Radio size="small" />} label="Cantidad mínima de artículos" disabled={off} />
          <FormControlLabel value="AMOUNT" control={<Radio size="small" />} label="Importe mínimo de compra" disabled={off} />
        </RadioGroup>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'flex-start' } }}>
          <NumberField
            label={d.buysKind === 'QUANTITY' ? 'Cantidad' : 'Importe'}
            value={d.buys}
            onChange={(buys) => set({ buys })}
            integer={d.buysKind === 'QUANTITY'}
            unit={d.buysKind === 'AMOUNT' ? symbol(currency) : undefined}
            prefix
            off={off}
            error={err('details.buys')}
          />
          <TargetSelect label="Cualquier artículo de" value={d.buysItems} onChange={(buysItems) => set({ buysItems })} off={off} />
          <PurchaseSelect value={d.purchaseType} onChange={(purchaseType) => set({ purchaseType })} off={off} />
        </Stack>
        <ItemsPicker tenant={tenant} shopId={shopId} value={d.buysItems} onChange={(buysItems) => set({ buysItems })} off={off} error={err('details.buysItems')} />

        <Divider />
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          El cliente obtiene
        </Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
          Los clientes deben agregar la cantidad de artículos especificada a continuación a su carrito.
        </Typography>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'flex-start' } }}>
          <NumberField label="Cantidad" value={d.getsQuantity} onChange={(getsQuantity) => set({ getsQuantity })} integer off={off} error={err('details.getsQuantity')} />
          <TargetSelect label="Cualquier artículo de" value={d.getsItems} onChange={(getsItems) => set({ getsItems })} off={off} />
        </Stack>
        <ItemsPicker tenant={tenant} shopId={shopId} value={d.getsItems} onChange={(getsItems) => set({ getsItems })} off={off} error={err('details.getsItems')} />

        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
          Con un valor descontado
        </Typography>
        <RadioGroup value={d.getsKind} onChange={(e) => set({ getsKind: e.target.value as DiscountDraft['getsKind'], getsValue: '' })} aria-label="Con un valor descontado">
          <FormControlLabel value="PERCENTAGE" control={<Radio size="small" />} label="Porcentaje" disabled={off} />
          {d.getsKind === 'PERCENTAGE' && (
            <NumberField label="Porcentaje" value={d.getsValue} onChange={(getsValue) => set({ getsValue })} unit="%" off={off} error={err('details.getsValue')} />
          )}
          <FormControlLabel value="AMOUNT" control={<Radio size="small" />} label="Importe de descuento por cada uno" disabled={off} />
          {d.getsKind === 'AMOUNT' && (
            <NumberField label="Importe" value={d.getsValue} onChange={(getsValue) => set({ getsValue })} unit={symbol(currency)} prefix off={off} error={err('details.getsValue')} />
          )}
          <FormControlLabel value="FREE" control={<Radio size="small" />} label="Gratis" disabled={off} />
        </RadioGroup>
        <Divider />
        <FormControlLabel
          control={<Checkbox size="small" checked={d.usesPerOrderEnabled} onChange={(e) => set({ usesPerOrderEnabled: e.target.checked })} />}
          label="Establece un número máximo de usos por pedido"
          disabled={off}
        />
        {d.usesPerOrderEnabled && (
          <NumberField label="Usos por pedido" value={d.usesPerOrder} onChange={(usesPerOrder) => set({ usesPerOrder })} integer off={off} error={err('details.usesPerOrderLimit')} />
        )}
      </Stack>
    </Card>
  );
}

function ShippingCard({ d, set, currency, off, err }: { d: DiscountDraft; set: Set; currency: string; off: boolean; err: Err }) {
  const countries = useMemo(() => allCountries(), []);
  return (
    <>
      <Card title="Países">
        <Stack spacing={1.5}>
          <RadioGroup value={d.allCountries ? 'ALL' : 'SOME'} onChange={(e) => set({ allCountries: e.target.value === 'ALL' })} aria-label="Países">
            <FormControlLabel value="ALL" control={<Radio size="small" />} label="Todos los países" disabled={off} />
            <FormControlLabel value="SOME" control={<Radio size="small" />} label="Países seleccionados" disabled={off} />
          </RadioGroup>
          {!d.allCountries && (
            <Autocomplete
              multiple
              options={countries.map((c) => c.code)}
              getOptionLabel={(code) => countryName(code) ?? code}
              value={d.countries}
              onChange={(_, countries) => set({ countries })}
              disabled={off}
              renderInput={(params) => <TextField {...params} size="small" label="Buscar países" error={!!err('details.countries')} helperText={err('details.countries')} />}
            />
          )}
        </Stack>
      </Card>
      <Card title="Tarifas de envío">
        <Stack>
          <FormControlLabel
            control={<Checkbox size="small" checked={d.maxShippingEnabled} onChange={(e) => set({ maxShippingEnabled: e.target.checked })} />}
            label="Excluir tarifas de envío por encima de cierto monto"
            disabled={off}
          />
          {d.maxShippingEnabled && (
            <NumberField label="Monto máximo" value={d.maxShipping} onChange={(maxShipping) => set({ maxShipping })} unit={symbol(currency)} prefix off={off} error={err('details.maxShippingPrice')} />
          )}
          <Box sx={{ mt: 2, maxWidth: 320 }}>
            <PurchaseSelect value={d.purchaseType} onChange={(purchaseType) => set({ purchaseType })} off={off} />
          </Box>
        </Stack>
      </Card>
    </>
  );
}

function DateTimeFields({
  label,
  date,
  time,
  onChange,
  zone,
  off,
  error,
}: {
  label: string;
  date: string;
  time: string;
  onChange: (date: string, time: string) => void;
  zone: string;
  off: boolean;
  error?: string;
}) {
  return (
    <Stack spacing={0.5}>
      <Stack direction="row" spacing={1}>
        <TextField
          type="date"
          size="small"
          label={`Fecha de ${label.toLowerCase()}`}
          value={date}
          onChange={(e) => onChange(e.target.value, time)}
          disabled={off}
          error={!!error}
          slotProps={{ inputLabel: { shrink: true } }}
        />
        <TextField
          type="time"
          size="small"
          label={`Hora (${zone})`}
          value={time}
          onChange={(e) => onChange(date, e.target.value)}
          disabled={off}
          error={!!error}
          slotProps={{ inputLabel: { shrink: true } }}
          sx={{ width: 150 }}
        />
      </Stack>
      {error && <FormHelperText error>{error}</FormHelperText>}
    </Stack>
  );
}
