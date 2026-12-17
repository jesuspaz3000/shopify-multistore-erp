import type { GrowthOverview } from '@erp/contracts';
import SpeedIcon from '@mui/icons-material/Speed';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import LinkButton from '@/components/ui/LinkButton';
import GrowthControls from './GrowthControls';
import GrowthNotices from './GrowthNotices';
import SalesChart from './SalesChart';
import TrafficCards from './TrafficCards';

type Props = { data: GrowthOverview; basePath: string; settingsHref: string };

/** Sección con título fuera de la tarjeta (como en Shopify). */
function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <Box component="section">
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1, flexWrap: 'wrap' }}>
        <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Box>
  );
}

/** Tarjeta de una línea con su botón a la derecha ("Campaign Autopilot", "Campañas recientes"). */
function CallToAction({ text, label, href }: { text: string; label: string; href: string }) {
  return (
    <Paper variant="outlined" sx={{ p: 2, borderRadius: 3 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
        <Typography variant="body2">{text}</Typography>
        <LinkButton href={href} size="small" variant="outlined" sx={{ flexShrink: 0, alignSelf: { xs: 'flex-start', sm: 'auto' } }}>
          {label}
        </LinkButton>
      </Stack>
    </Paper>
  );
}

/** Crecimiento: rendimiento de marketing, sesiones por tipo de tráfico, Autopilot y campañas. */
export default function GrowthOverviewView({ data, basePath, settingsHref }: Props) {
  const query = `?range=${data.range}`;
  return (
    <Stack spacing={3}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <SpeedIcon sx={{ color: 'text.secondary' }} />
        <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
          Crecimiento
        </Typography>
      </Stack>

      <GrowthNotices data={data} settingsHref={settingsHref} />

      <Section
        title="Rendimiento de marketing"
        action={
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <GrowthControls range={data.range} />
            <LinkButton href={`${basePath}/attribution${query}`} size="small">
              Ver detalles
            </LinkButton>
          </Stack>
        }
      >
        <Stack spacing={2}>
          <SalesChart data={data} />
          <TrafficCards key={`${data.range}-${data.traffic.map((t) => t.type).join()}`} traffic={data.traffic} currency={data.currency} />
        </Stack>
      </Section>

      <Section title="Campaign Autopilot">
        <CallToAction text="Conecta canales para promocionar tus productos automáticamente con campañas gestionadas." label="Comenzar" href={`${basePath}/autopilot`} />
      </Section>

      <Section title="Campañas recientes">
        <CallToAction text="Crea campañas para evaluar cómo las iniciativas de marketing impulsan los objetivos comerciales." label="Crear campaña" href={`${basePath}/campaigns`} />
      </Section>
    </Stack>
  );
}
