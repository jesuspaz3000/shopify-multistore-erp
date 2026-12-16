import Stack from '@mui/material/Stack';
import { HeaderSkeleton, ListPageSkeleton, OverviewSkeleton, ProductFormSkeleton } from '@/components/skeletons';

/**
 * Contenido provisional desde el click en el menú hasta que responde el servidor (después, cada página
 * muestra su propio skeleton). Tiene la forma de la sección de destino para que no salte al cambiar.
 * `path`: ruta de destino, /{tenant}/{shop}/{sección} o /{tenant}/settings.
 */
export default function NavigationSkeleton({ path }: { path: string }) {
  const [, , scope, ...rest] = path.split('/');
  const section = rest.join('/');
  if (scope !== 'settings' && section === '') return <OverviewSkeleton />;
  if (section === 'products') return <ListPageSkeleton title="h5" filters={1} columns={5} rows={6} />;
  if (section === 'products/collections') return <ListPageSkeleton title="h5" filters={1} columns={4} rows={6} />;
  if (/^products\/(collections\/)?(new|\d+)$/.test(section)) return <ProductFormSkeleton />;
  if (section === 'customers') return <ListPageSkeleton title="h5" filters={1} columns={5} rows={6} />;
  if (/^customers\/(new|\d+)$/.test(section)) return <ProductFormSkeleton />;
  if (scope === 'settings' || section === 'inventory') return <ListPageSkeleton title="h5" />;
  // Secciones que aún no tienen listado: solo el encabezado.
  return (
    <Stack aria-busy="true" aria-label="Cargando">
      <HeaderSkeleton title="h5" action={false} />
    </Stack>
  );
}
