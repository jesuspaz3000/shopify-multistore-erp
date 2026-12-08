'use client';

import {
  type CollectionOption,
  type LocationOptionResponse,
  PRODUCT_STATUSES,
  type ProductFacetsResponse,
  productInputSchema,
  type ProductResponse,
  type ProductStatus,
} from '@erp/contracts';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Slide from '@mui/material/Slide';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import RichTextEditor from '@/components/ui/RichTextEditor';
import { DRAWER_WIDTH } from '@/components/layout/layout-sizes';
import Link from '@/components/ui/Link';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createProduct, deleteProduct, updateProduct } from '../api/products.api';
import { PRODUCT_STATUS_LABELS } from '../product-labels';
import { InventoryFields, PricingFields, ShippingFields } from '../variants/VariantFields';
import type { VariantFields } from '../variants/variant-ops';
import VariantsSection from '../variants/VariantsSection';
import { errorsOf, initialState, mapErrors, type ProductFormState, toInput } from './product-form-state';
import CategoryPicker from './CategoryPicker';
import CollectionsField from './CollectionsField';
import MediaSection from './MediaSection';
import SeoSection from './SeoSection';
import ShopifySyncStatus from './ShopifySyncStatus';

type Props = {
  /** Base de las rutas de producto: /{tenant}/{shop}/products */
  basePath: string;
  tenant: string;
  /** Producto a editar; sin él se crea uno nuevo. */
  product?: ProductResponse;
  currency: string;
  canWrite: boolean;
  /** Bodegas activas (cantidad inicial al crear; disponible al editar). */
  locations: LocationOptionResponse[];
  /** Valores ya usados en el catálogo (sugerencias de tipo, proveedor y etiquetas). */
  facets: ProductFacetsResponse;
  /** Colecciones de la empresa (para elegir las del producto). */
  collections: CollectionOption[];
};

const CHECK_FIELDS = 'Revisa los campos marcados';

/** Lo que se guardaría: dos estados con el mismo snapshot no tienen cambios (los uid internos no cuentan). */
const snapshot = (state: ProductFormState) => JSON.stringify(toInput(state));
const STALE_PREFIX = 'Otra persona';

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }}>
      {title && (
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 2 }}>
          {title}
        </Typography>
      )}
      {children}
    </Paper>
  );
}

/** Página de producto al estilo de Shopify: contenido a la izquierda, estado y organización a la derecha. */
export default function ProductForm({ basePath, tenant, product, currency, canWrite, locations, facets, collections }: Props) {
  const router = useRouter();
  const [state, setState] = useState<ProductFormState>(() => initialState(product));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [heading, setHeading] = useState(product?.title ?? 'Nuevo producto');
  const [savedHandle, setSavedHandle] = useState(product?.handle);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const initialRef = useRef(product);
  // Lo último guardado (o el formulario vacío al crear): Guardar solo se activa si hay cambios.
  const [baseline, setBaseline] = useState(() => snapshot(initialState(product)));
  const dirty = snapshot(state) !== baseline;

  // Como en Shopify: salir de la página (recargar, cerrar) con cambios sin guardar pide confirmación.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  const notify = useUiStore((s) => s.notify);
  const disabled = !canWrite;

  // Next 16 conserva las páginas ocultas (<Activity>): al salir se descarta lo escrito,
  // para que "Nuevo producto" no muestre el borrador del producto anterior.
  useLayoutEffect(() => {
    const initial = initialRef.current;
    return () => {
      setState(initialState(initial));
      setErrors({});
      setFormError(null);
      setSaving(false);
    };
  }, []);

  const set = (patch: Partial<ProductFormState>, clear: string[] = []) => {
    setState((prev) => ({ ...prev, ...patch }));
    if (clear.length) setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !clear.includes(k))));
    setFormError((prev) => (prev === CHECK_FIELDS ? null : prev));
  };

  const single = state.options.length === 0 ? state.variants[0] : undefined;
  const changeSingle = (patch: Partial<VariantFields>) => {
    if (!single) return;
    set(
      { variants: [{ ...single, fields: { ...single.fields, ...patch } }] },
      Object.keys(patch).map((k) => `${single.uid}.${k}`),
    );
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const input = toInput(state);
    const parsed = productInputSchema.safeParse(input);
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
      if (product) {
        const saved = await updateProduct(tenant, product.id, input);
        setState(initialState(saved)); // las variantes nuevas ya tienen id
        setBaseline(snapshot(initialState(saved)));
        setHeading(saved.title);
        setSavedHandle(saved.handle);
        initialRef.current = saved;
        notify(saved.shopify.length > 0 ? 'Producto guardado. Los cambios se envían a Shopify en unos segundos.' : 'Producto guardado');
        router.refresh();
      } else {
        const saved = await createProduct(tenant, input);
        notify(`Producto "${saved.title}" creado`);
        router.push(basePath); // a la lista (el formulario se descarta al salir)
        return;
      }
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

  /** Vuelve a lo último guardado. */
  const discard = () => {
    // Con la descripción tal como la dejó el editor (la del punto de partida).
    const { description } = JSON.parse(baseline) as { description: string };
    setState({ ...initialState(initialRef.current), description });
    setErrors({});
    setFormError(null);
  };

  const remove = async () => {
    if (!product) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteProduct(tenant, product.id);
      notify(`Producto "${product.title}" eliminado`);
      router.push(basePath);
    } catch (error) {
      setDeleteError(error instanceof ApiError ? error.message : 'No se pudo eliminar el producto');
      setDeleting(false);
    }
  };

  const status = product ? PRODUCT_STATUS_LABELS[product.status] : null;
  const inventoryPath = basePath.replace(/\/products$/, '/inventory');
  const singleProps = single && {
    fields: single.fields,
    onChange: changeSingle,
    errors: errorsOf(errors, single.uid),
    currency,
    disabled,
  };

  return (
    <Box component="form" onSubmit={save} noValidate sx={{ maxWidth: 1100, mx: 'auto' }}>
      {/*
        Aviso de cambios sin guardar (como en Shopify): píldora fija (respecto a la ventana, no ocupa espacio).
        En escritorio va dentro de la barra superior, centrada en sus 64 px; en pantallas chicas la barra ya
        está llena (menú y tienda), así que va justo debajo.
      */}
      <Box
        sx={(t) => ({
          position: 'fixed',
          top: { xs: 64, sm: 72, md: 12 },
          left: { xs: 0, md: DRAWER_WIDTH },
          right: 0,
          zIndex: t.zIndex.appBar + 1,
          display: 'flex',
          justifyContent: 'center',
          px: 2,
          pointerEvents: 'none', // solo la píldora recibe clics, no la franja vacía a sus lados
        })}
      >
        <Slide in={canWrite && dirty} direction="down" mountOnEnter unmountOnExit>
          <Paper
            elevation={8}
            role="region"
            aria-label="Cambios sin guardar"
            // Colores opacos e invertidos respecto al tema.
            sx={(t) => ({
              pointerEvents: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              py: 0.5,
              pl: 2,
              pr: 0.5,
              borderRadius: 999,
              bgcolor: 'grey.900',
              color: 'common.white',
              '& .MuiButton-root': { borderRadius: 999, textTransform: 'none', fontWeight: 600, px: 1.75, boxShadow: 'none' },
              ...t.applyStyles('dark', { bgcolor: 'grey.100', color: 'grey.900' }),
            })}
          >
            <Typography variant="body2" sx={{ fontWeight: 500, mr: 0.75, whiteSpace: 'nowrap' }}>
              {product ? 'Cambios sin guardar' : 'Producto sin guardar'}
            </Typography>
            <Button
              size="small"
              onClick={product ? discard : () => router.push(basePath)}
              disabled={saving}
              sx={(t) => ({
                bgcolor: 'grey.800',
                color: 'common.white',
                '&:hover': { bgcolor: 'grey.700' },
                ...t.applyStyles('dark', { bgcolor: 'grey.300', color: 'grey.900', '&:hover': { bgcolor: 'grey.400' } }),
              })}
            >
              Descartar
            </Button>
            <Button
              size="small"
              type="submit"
              variant="contained"
              loading={saving}
              sx={(t) => ({
                bgcolor: 'common.white',
                color: 'grey.900',
                '&:hover': { bgcolor: 'grey.200', boxShadow: 'none' },
                ...t.applyStyles('dark', { bgcolor: 'grey.900', color: 'common.white', '&:hover': { bgcolor: 'grey.800' } }),
              })}
            >
              Guardar
            </Button>
          </Paper>
        </Slide>
      </Box>

      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
        <IconButton component={Link} href={basePath} aria-label="Volver a productos">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
          {heading}
        </Typography>
        {status && <Chip size="small" label={status.label} color={status.color} sx={{ flexShrink: 0 }} />}
      </Stack>
      {product && <ShopifySyncStatus tenant={tenant} productId={product.id} shops={product.shopify} canWrite={canWrite} />}

      {!canWrite && (
        <Alert severity="info" sx={{ mb: 2 }}>
          Tu rol solo permite ver el catálogo.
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
            <Section>
              <Stack spacing={2}>
                <TextField
                  label="Título"
                  placeholder="Polera de manga corta"
                  value={state.title}
                  onChange={(e) => set({ title: e.target.value }, ['title'])}
                  error={!!errors.title}
                  helperText={errors.title}
                  disabled={disabled}
                  autoFocus={!product}
                  fullWidth
                />
                <RichTextEditor
                  label="Descripción"
                  value={state.description}
                  onChange={(description) => set({ description }, ['description'])}
                  // Misma descripción en la forma del editor: se toma como punto de partida (no es un cambio).
                  onNormalize={(description) => {
                    setState((prev) => ({ ...prev, description }));
                    setBaseline((prev) => JSON.stringify({ ...(JSON.parse(prev) as object), description }));
                  }}
                  error={errors.description}
                  disabled={disabled}
                />
                <MediaSection
                  tenant={tenant}
                  media={state.media}
                  onChange={(media) => set({ media }, ['media'])}
                  onAdd={(item) =>
                    setState((prev) => (prev.media.some((m) => m.id === item.id) ? prev : { ...prev, media: [...prev.media, item] }))
                  }
                  disabled={disabled}
                />
                {errors.media && <Alert severity="error">{errors.media}</Alert>}
                <CategoryPicker
                  tenant={tenant}
                  value={state.category}
                  onChange={(category) => set({ category }, ['categoryId'])}
                  error={errors.categoryId}
                  disabled={disabled}
                />
              </Stack>
            </Section>

            {/* Sin variantes, precio/inventario/envío son del producto; con variantes, de cada variante. */}
            {singleProps && (
              <>
                <Section>
                  <PricingFields {...singleProps} />
                </Section>
                <Section>
                  <InventoryFields
                    {...singleProps}
                    locations={locations}
                    levels={single?.id === undefined ? undefined : (single.levels ?? [])}
                    inventoryHref={single?.fields.sku ? `${inventoryPath}?q=${encodeURIComponent(single.fields.sku)}` : inventoryPath}
                    locationsHref={`/${tenant}/settings/locations`}
                  />
                </Section>
                <Section>
                  <ShippingFields {...singleProps} />
                </Section>
              </>
            )}

            <Section title="Variantes">
              {errors.variants && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {errors.variants}
                </Alert>
              )}
              {errors.options && (
                <Alert severity="error" sx={{ mb: 2 }}>
                  {errors.options}
                </Alert>
              )}
              <VariantsSection
                options={state.options}
                variants={state.variants}
                onChange={(options, variants) => set({ options, variants }, ['options', 'variants'])}
                errors={errors}
                currency={currency}
                disabled={disabled}
                locations={locations}
                inventoryHref={inventoryPath}
              />
            </Section>

            <Section>
              <SeoSection
                title={state.title}
                description={state.description}
                seoTitle={state.seoTitle}
                seoDescription={state.seoDescription}
                handle={state.handle === savedHandle ? '' : state.handle}
                savedHandle={savedHandle}
                errors={errors}
                disabled={disabled}
                onChange={(patch) => set(patch, Object.keys(patch))}
              />
            </Section>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Stack spacing={2.5}>
            <Section title="Estado">
              <TextField
                select
                value={state.status}
                onChange={(e) => set({ status: e.target.value as ProductStatus })}
                disabled={disabled}
                helperText="Borrador: aún no se vende. Archivado: ya no se vende."
                fullWidth
                slotProps={{ htmlInput: { 'aria-label': 'Estado' } }}
              >
                {PRODUCT_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {PRODUCT_STATUS_LABELS[s].label}
                  </MenuItem>
                ))}
              </TextField>
            </Section>
            <Section title="Organización del producto">
              <Stack spacing={2}>
                {/* Elegir uno ya usado o escribir uno nuevo (como en Shopify). */}
                <Autocomplete
                  freeSolo
                  disabled={disabled}
                  options={facets.productTypes}
                  inputValue={state.productType}
                  onInputChange={(_, value) => set({ productType: value }, ['productType'])}
                  renderInput={(params) => (
                    <TextField {...params} label="Tipo" error={!!errors.productType} helperText={errors.productType ?? 'Ej. Poleras, Tazas'} />
                  )}
                />
                <Autocomplete
                  freeSolo
                  disabled={disabled}
                  options={facets.vendors}
                  inputValue={state.vendor}
                  onInputChange={(_, value) => set({ vendor: value }, ['vendor'])}
                  renderInput={(params) => <TextField {...params} label="Proveedor" error={!!errors.vendor} helperText={errors.vendor} />}
                />
                <CollectionsField
                  tenant={tenant}
                  options={collections}
                  value={state.collections}
                  onChange={(value) => set({ collections: value }, ['collectionIds'])}
                  disabled={disabled}
                  error={errors.collectionIds}
                />
                <Autocomplete
                  multiple
                  freeSolo
                  autoSelect
                  disabled={disabled}
                  options={facets.tags}
                  value={state.tags}
                  onChange={(_, tags) => set({ tags: tags.map((t) => t.trim()).filter(Boolean) }, ['tags'])}
                  renderValue={(values, getItemProps) =>
                    values.map((value, i) => {
                      const { key, ...itemProps } = getItemProps({ index: i });
                      return <Chip key={key} size="small" label={value} {...itemProps} />;
                    })
                  }
                  renderInput={(params) => (
                    <TextField {...params} label="Etiquetas" helperText={errors.tags ?? 'Escribe y presiona Enter'} error={!!errors.tags} />
                  )}
                />
              </Stack>
            </Section>
          </Stack>
        </Grid>
      </Grid>

      {/* Pie (como en Shopify): eliminar a la izquierda, guardar a la derecha (solo con cambios). */}
      {canWrite && (
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 3, pt: 3, borderTop: 1, borderColor: 'divider' }}>
          {product ? (
            <Button color="error" variant="outlined" onClick={() => setConfirmDelete(true)} disabled={saving}>
              Eliminar producto
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" variant="contained" disabled={!dirty} loading={saving}>
            Guardar
          </Button>
        </Stack>
      )}

      <ConfirmDialog
        item={confirmDelete ? (product ?? null) : null}
        title={() => '¿Eliminar el producto?'}
        description={(p) => (
          <>
            <strong>{p.title}</strong> y sus {p.variants.length} variante{p.variants.length === 1 ? '' : 's'} desaparecerán del
            catálogo. Sus SKU quedarán libres.
          </>
        )}
        busy={deleting}
        error={deleteError}
        onConfirm={remove}
        onCancel={() => {
          setConfirmDelete(false);
          setDeleteError(null);
        }}
      />
    </Box>
  );
}
