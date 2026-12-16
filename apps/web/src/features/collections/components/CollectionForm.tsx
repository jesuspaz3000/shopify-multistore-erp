'use client';

import {
  COLLECTION_CONDITION_FIELDS,
  collectionInputSchema,
  type CollectionMatchType,
  type CollectionResponse,
  MAX_COLLECTION_CONDITIONS,
  type ProductFacetsResponse,
  type ShopOptionResponse,
} from '@erp/contracts';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Grid from '@mui/material/Grid';
import IconButton from '@mui/material/IconButton';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useRouter } from 'next/navigation';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Link from '@/components/ui/Link';
import RichTextEditor from '@/components/ui/RichTextEditor';
import UnsavedChangesBar from '@/components/ui/UnsavedChangesBar';
import SeoSection from '@/features/products/components/SeoSection';
import { ApiError } from '@/lib/http';
import { useUiStore } from '@/stores/UiStoreProvider';
import { createCollection, deleteCollections, updateCollection } from '../api/collections.api';
import { CONDITION_LABELS, conditionText } from '../collection-labels';
import { type CollectionFormState, initialState, mapErrors, newCondition, toInput, toMembership } from './collection-form-state';
import CollectionImage from './CollectionImage';
import CollectionProductsGrid from './CollectionProductsGrid';
import CollectionShopsCard from './CollectionShopsCard';
import ConditionEditor from './ConditionEditor';
import ProductPickerDialog from './ProductPickerDialog';

type Props = {
  tenant: string;
  /** /{tenant}/{shop}/products */
  productsPath: string;
  /** Colección a editar; sin ella se crea una nueva. */
  collection?: CollectionResponse;
  currency: string;
  canWrite: boolean;
  facets: ProductFacetsResponse;
  shops: ShopOptionResponse[];
  /** Tienda elegida arriba (null = todas). */
  shop: string | null;
};

const CHECK_FIELDS = 'Revisa los campos marcados';
const STALE_PREFIX = 'Otra persona';
const snapshot = (state: CollectionFormState) => JSON.stringify(toInput(state));

/** Nueva: marcada la tienda elegida arriba, o la única conectada. */
function defaultShops(shops: ShopOptionResponse[], current: string | null): number[] {
  const connected = shops.filter((s) => s.connected);
  const chosen = connected.find((s) => s.handle === current) ?? (current === null && connected.length === 1 ? connected[0] : undefined);
  return chosen ? [chosen.id] : [];
}

function Section({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2.5 }}>
      {title && (
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, mb: 1.5 }}>
          {title}
        </Typography>
      )}
      {children}
    </Paper>
  );
}

/** Página de colección al estilo de Shopify: datos y productos a la izquierda; condiciones y tiendas a la derecha. */
export default function CollectionForm({ tenant, productsPath, collection, currency, canWrite, facets, shops, shop }: Props) {
  const router = useRouter();
  const notify = useUiStore((s) => s.notify);
  const listPath = `${productsPath}/collections`;
  const [initial, setInitial] = useState(() => initialState(collection, defaultShops(shops, shop)));
  const initialRef = useRef(initial);
  const [state, setState] = useState<CollectionFormState>(initial);
  // Lo último guardado (o el formulario vacío al crear): solo se guarda si hay cambios.
  const [baseline, setBaseline] = useState(() => snapshot(initial));
  const [categoryNames, setCategoryNames] = useState(collection?.categoryNames ?? {});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [conditionMenu, setConditionMenu] = useState<HTMLElement | null>(null);
  const [picking, setPicking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const dirty = snapshot(state) !== baseline;
  const disabled = !canWrite;
  // Usa algo que el ERP no edita (exclusiones, subcolecciones…): sus productos solo se ven.
  const managed = collection?.shopifyManaged ?? false;
  // URL de la vista previa: la tienda elegida arriba o la primera donde está (o estará) la colección.
  const inShops = new Set([...(collection?.shopify.map((x) => x.shopId) ?? []), ...state.shopIds]);
  const seoDomain = (shops.find((s) => s.handle === shop) ?? shops.find((s) => inShops.has(s.id) && s.domain))?.domain ?? null;

  // Next 16 conserva las páginas ocultas (<Activity>): al salir se descarta lo escrito.
  useLayoutEffect(
    () => () => {
      setState(initialRef.current);
      setErrors({});
      setFormError(null);
      setImageError(null);
      setSaving(false);
    },
    [],
  );

  const set = (patch: Partial<CollectionFormState>, clear: string[] = Object.keys(patch)) => {
    setState((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !clear.includes(k))));
    setFormError((prev) => (prev === CHECK_FIELDS ? null : prev));
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const input = toInput(state);
    const parsed = collectionInputSchema.safeParse(input);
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
      const saved = collection ? await updateCollection(tenant, collection.id, input) : await createCollection(tenant, input);
      const sent = saved.shopify.length > 0 ? ' Se envía a Shopify en unos segundos.' : '';
      if (!collection) {
        notify(`Colección "${saved.title}" creada.${sent}`);
        router.push(listPath); // a la lista (el formulario se descarta al salir)
        return;
      }
      const next = initialState(saved);
      initialRef.current = next;
      setInitial(next);
      setState(next);
      setBaseline(snapshot(next));
      notify(`Colección guardada.${sent}`);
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

  const discard = () => {
    // Con la descripción tal como la dejó el editor (la del punto de partida).
    const { description } = JSON.parse(baseline) as { description: string };
    setState({ ...initial, description });
    setErrors({});
    setFormError(null);
    setImageError(null);
  };

  const remove = async () => {
    if (!collection) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteCollections(tenant, [collection.id]);
      notify(`Colección "${collection.title}" eliminada`);
      router.push(listPath);
    } catch (error) {
      setDeleteError(error instanceof ApiError ? error.message : 'No se pudo eliminar la colección');
      setDeleting(false);
    }
  };

  return (
    <Box component="form" onSubmit={save} noValidate sx={{ maxWidth: 1100, mx: 'auto' }}>
      <UnsavedChangesBar
        open={canWrite && dirty}
        label={collection ? 'Cambios sin guardar' : 'Colección sin guardar'}
        saving={saving}
        onDiscard={collection ? discard : () => router.push(listPath)}
      />
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
        <IconButton component={Link} href={listPath} aria-label="Volver a colecciones">
          <ArrowBackIcon />
        </IconButton>
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600, minWidth: 0 }} noWrap>
          {collection?.title ?? 'Nueva colección'}
        </Typography>
      </Stack>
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
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                  <CollectionImage tenant={tenant} value={state.image} onChange={(image) => set({ image })} onError={setImageError} disabled={disabled} />
                  <TextField
                    variant="standard"
                    placeholder="Nombre de la colección"
                    value={state.title}
                    onChange={(e) => set({ title: e.target.value })}
                    error={!!errors.title}
                    helperText={errors.title}
                    disabled={disabled}
                    autoFocus={!collection}
                    fullWidth
                    slotProps={{ htmlInput: { 'aria-label': 'Nombre de la colección' }, input: { sx: { fontSize: '1.5rem', fontWeight: 600 } } }}
                  />
                </Stack>
                {(imageError ?? errors.imageId) && <Alert severity="error">{imageError ?? errors.imageId}</Alert>}
                <RichTextEditor
                  label="Descripción"
                  value={state.description}
                  onChange={(description) => set({ description })}
                  // Misma descripción en la forma del editor: se toma como punto de partida (no es un cambio).
                  onNormalize={(description) => {
                    setState((prev) => ({ ...prev, description }));
                    setBaseline((prev) => JSON.stringify({ ...(JSON.parse(prev) as object), description }));
                  }}
                  error={errors.description}
                  disabled={disabled}
                />
              </Stack>
            </Section>

            <Section>
              <CollectionProductsGrid
                tenant={tenant}
                productsPath={productsPath}
                membership={toMembership(state)}
                savedId={managed ? collection?.id : undefined}
                sortOrder={state.sortOrder}
                onSort={(sortOrder) => set({ sortOrder })}
                onRemove={(id) => set({ productIds: state.productIds.filter((x) => x !== id) })}
                disabled={disabled}
              />
            </Section>

            <Section>
              <SeoSection
                kind="collections"
                title={state.title}
                description={state.description}
                seoTitle={state.seoTitle}
                seoDescription={state.seoDescription}
                handle={state.handle === collection?.handle ? '' : state.handle}
                savedHandle={collection?.handle}
                domain={seoDomain}
                imageUrl={state.image?.url}
                errors={errors}
                disabled={disabled}
                onChange={(patch) => set(patch)}
              />
            </Section>
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, md: 4 }}>
          <Stack spacing={2.5}>
            <Section title="Productos">
              {managed && collection ? (
                <Stack spacing={1.5}>
                  <Alert severity="info">Usa opciones que por ahora solo se editan en Shopify. Sus productos se actualizan solos desde la tienda.</Alert>
                  {collection.conditions.map((c, i) => (
                    <Typography key={i} variant="body2">
                      {conditionText(c, currency, categoryNames)}
                    </Typography>
                  ))}
                </Stack>
              ) : (
                <Stack spacing={1.5}>
                  {state.conditions.length > 1 && (
                    <TextField
                      select
                      size="small"
                      label="Los productos deben cumplir"
                      value={state.matchType}
                      onChange={(e) => set({ matchType: e.target.value as CollectionMatchType })}
                      disabled={disabled}
                      fullWidth
                    >
                      <MenuItem value="ALL">Todas las condiciones</MenuItem>
                      <MenuItem value="ANY">Cualquier condición</MenuItem>
                    </TextField>
                  )}
                  {state.conditions.map((condition) => (
                    <ConditionEditor
                      key={condition.uid}
                      tenant={tenant}
                      condition={condition}
                      onChange={(next) => set({ conditions: state.conditions.map((c) => (c.uid === next.uid ? next : c)) }, [next.uid])}
                      onRemove={() => set({ conditions: state.conditions.filter((c) => c.uid !== condition.uid) }, [condition.uid])}
                      currency={currency}
                      facets={facets}
                      categoryNames={categoryNames}
                      onCategoryName={(id, name) => setCategoryNames((prev) => ({ ...prev, [id]: name }))}
                      error={errors[condition.uid]}
                      disabled={disabled}
                    />
                  ))}
                  {!disabled && (
                    <>
                      <Button
                        variant="outlined"
                        color="inherit"
                        startIcon={<AddIcon />}
                        onClick={(e) => setConditionMenu(e.currentTarget)}
                        disabled={state.conditions.length >= MAX_COLLECTION_CONDITIONS}
                        aria-haspopup="menu"
                        fullWidth
                      >
                        Agregar condición
                      </Button>
                      <Button variant="outlined" color="inherit" onClick={() => setPicking(true)} fullWidth>
                        Agregar productos
                      </Button>
                    </>
                  )}
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {state.productIds.length > 0 && `${state.productIds.length} elegido${state.productIds.length === 1 ? '' : 's'} a mano. `}
                    Con condiciones, los productos entran y salen solos al cambiar sus datos, precio o existencias.
                  </Typography>
                  {(errors.productIds ?? errors.conditions) && <Alert severity="error">{errors.productIds ?? errors.conditions}</Alert>}
                </Stack>
              )}
            </Section>
            <Section title="Tiendas">
              <CollectionShopsCard
                tenant={tenant}
                collectionId={collection?.id}
                synced={collection?.shopify ?? []}
                shops={shops}
                value={state.shopIds}
                onChange={(shopIds) => set({ shopIds })}
                canWrite={canWrite}
              />
            </Section>
          </Stack>
        </Grid>
      </Grid>

      {canWrite && (
        <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mt: 3, pt: 3, borderTop: 1, borderColor: 'divider' }}>
          {collection ? (
            <Button color="error" variant="outlined" onClick={() => setConfirmDelete(true)} disabled={saving}>
              Eliminar colección
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" variant="contained" disabled={!dirty} loading={saving}>
            Guardar
          </Button>
        </Stack>
      )}

      <Menu anchorEl={conditionMenu} open={!!conditionMenu} onClose={() => setConditionMenu(null)}>
        {COLLECTION_CONDITION_FIELDS.map((field) => (
          <MenuItem
            key={field}
            onClick={() => {
              setConditionMenu(null);
              set({ conditions: [...state.conditions, newCondition(field)] });
            }}
          >
            {CONDITION_LABELS[field]}
          </MenuItem>
        ))}
      </Menu>
      <ProductPickerDialog
        tenant={tenant}
        shop={shop}
        open={picking}
        value={state.productIds}
        onClose={() => setPicking(false)}
        onConfirm={(productIds) => {
          set({ productIds });
          setPicking(false);
        }}
      />
      <ConfirmDialog
        item={confirmDelete ? (collection ?? null) : null}
        title={() => '¿Eliminar la colección?'}
        description={(c) => (
          <>
            <strong>{c.title}</strong> se eliminará
            {c.shopify.length > 0 && ` también en Shopify (${c.shopify.map((s) => s.shopName).join(', ')})`}. Sus productos no se eliminan.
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
