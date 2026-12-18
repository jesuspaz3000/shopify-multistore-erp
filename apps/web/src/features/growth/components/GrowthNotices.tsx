import type { GrowthOverview } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import Stack from '@mui/material/Stack';
import TextLink from '@/components/ui/TextLink';

const names = (list: { name: string }[]) => list.map((s) => s.name).join(', ');

/** Por qué faltan datos: tienda sin conectar, sin el permiso read_reports, con otra moneda o con error de Shopify. */
export default function GrowthNotices({
  data,
  settingsHref,
  subject = 'El rendimiento de marketing',
}: {
  data: Pick<GrowthOverview, 'shops'>;
  settingsHref: string;
  /** Qué se lee de Shopify (para el aviso sin tiendas). */
  subject?: string;
}) {
  const { included, missingScope, otherCurrency, failed } = data.shops;
  const nothing = !included.length && !missingScope.length && !failed.length && !otherCurrency.length;
  if (!nothing && !missingScope.length && !otherCurrency.length && !failed.length) return null;

  return (
    <Stack spacing={1}>
      {nothing && (
        <Alert severity="info">
          No hay tiendas conectadas a Shopify. {subject} se lee de Shopify: conecta una tienda en{' '}
          <TextLink href={settingsHref}>Configuración → Tiendas</TextLink>.
        </Alert>
      )}
      {missingScope.length > 0 && (
        <Alert severity="warning">
          {names(missingScope)}: la app de Shopify no tiene permiso para leer los informes (read_reports). Agrégalo en Shopify Dev y pulsa
          Actualizar en <TextLink href={settingsHref}>Configuración → Tiendas</TextLink>.
        </Alert>
      )}
      {otherCurrency.length > 0 && (
        <Alert severity="info">
          {names(otherCurrency)} {otherCurrency.length === 1 ? 'usa' : 'usan'} otra moneda y no se suma{otherCurrency.length === 1 ? '' : 'n'} aquí: elige esa tienda arriba para verla.
        </Alert>
      )}
      {failed.map((s) => (
        <Alert key={s.id} severity="error">
          {s.name}: no se pudieron leer sus datos de Shopify ({s.message}). Vuelve a intentarlo en unos minutos.
        </Alert>
      ))}
    </Stack>
  );
}
