import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import LinearProgress from '@mui/material/LinearProgress';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import LinkButton from '@/components/ui/LinkButton';
import type { SetupStep } from '../home-tasks';
import HomeCard from './HomeCard';

/** Primeros pasos (se oculta cuando están todos hechos). El primero pendiente lleva el botón. */
export default function SetupGuide({ steps }: { steps: SetupStep[] }) {
  const done = steps.filter((s) => s.done).length;
  if (done === steps.length) return null;
  const next = steps.find((s) => !s.done);
  return (
    <HomeCard
      title="Primeros pasos"
      action={
        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
          {done} de {steps.length} completados
        </Typography>
      }
    >
      <LinearProgress variant="determinate" value={(done / steps.length) * 100} sx={{ mb: 2, borderRadius: 1 }} aria-label="Progreso" />
      <Stack spacing={1.5} component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {steps.map((s) => (
          <Stack key={s.key} component="li" direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
            {s.done ? <CheckCircleIcon color="success" fontSize="small" sx={{ mt: 0.25 }} /> : <RadioButtonUncheckedIcon fontSize="small" sx={{ mt: 0.25, color: 'text.disabled' }} />}
            <Stack spacing={0.5} sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="body2" sx={{ fontWeight: 600, color: s.done ? 'text.secondary' : 'text.primary', textDecoration: s.done ? 'line-through' : 'none' }}>
                {s.label}
              </Typography>
              {s === next && (
                <>
                  <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                    {s.help}
                  </Typography>
                  <div>
                    <LinkButton href={s.href} variant="contained" size="small">
                      {s.label}
                    </LinkButton>
                  </div>
                </>
              )}
            </Stack>
          </Stack>
        ))}
      </Stack>
    </HomeCard>
  );
}
