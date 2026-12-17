import AutoModeOutlinedIcon from '@mui/icons-material/AutoModeOutlined';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { Suspense } from 'react';
import { OverviewSkeleton } from '@/components/skeletons';
import TextLink from '@/components/ui/TextLink';
import { getShopOptions } from '@/features/shops/api/shops.server';

export const metadata: Metadata = { title: 'Autopilot' };

type Props = PageProps<'/[tenant]/[shop]/growth/autopilot'>;

export default function AutopilotPage({ params }: Props) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Autopilot params={params} />
    </Suspense>
  );
}

/** Admin de Shopify de la tienda: admin.shopify.com/store/{nombre}/marketing. */
const marketingAdmin = (domain: string) => `https://admin.shopify.com/store/${encodeURIComponent(domain.replace(/\.myshopify\.com$/, ''))}/marketing`;

async function Autopilot({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const shops = (await getShopOptions(tenant)).filter((s) => s.connected && s.myshopifyDomain && (shop === 'all' || s.handle === shop));

  return (
    <Stack spacing={3} sx={{ maxWidth: 820, mx: 'auto', width: '100%' }}>
      <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
        Campaign Autopilot
      </Typography>
      <Paper variant="outlined" sx={{ p: 3, borderRadius: 3 }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3}>
          <AutoModeOutlinedIcon sx={{ fontSize: 40, color: 'text.secondary' }} />
          <Box>
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
              Campañas automáticas gestionadas por Shopify
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 0.5 }}>
              Autopilot conecta tus canales (Google, Meta, Shop…) y crea y ajusta campañas para promocionar tus productos. Se activa y se
              configura en el admin de Shopify: Shopify no ofrece a las apps una forma de manejarlo.
            </Typography>
            <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
              Lo que venden esas campañas sí aparece aquí, en <TextLink href={`/${tenant}/${shop}/growth/attribution`}>Atribución</TextLink>.
            </Typography>
          </Box>
        </Stack>
      </Paper>

      {shops.length === 0 ? (
        <Alert severity="info">
          No hay tiendas conectadas a Shopify. Conecta una en <TextLink href={`/${tenant}/settings/shops`}>Configuración → Tiendas</TextLink>.
        </Alert>
      ) : (
        <Stack spacing={1}>
          {shops.map((s) => (
            <Paper key={s.id} variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {s.name}
                  </Typography>
                  <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {s.domain}
                  </Typography>
                </Box>
                <Button
                  href={marketingAdmin(s.myshopifyDomain!)}
                  target="_blank"
                  rel="noopener noreferrer"
                  variant="outlined"
                  size="small"
                  endIcon={<OpenInNewIcon fontSize="small" />}
                  sx={{ alignSelf: { xs: 'flex-start', sm: 'auto' } }}
                >
                  Abrir en Shopify
                </Button>
              </Stack>
            </Paper>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
