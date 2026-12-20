import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';

type Props = {
  id?: string;
  icon: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
};

/** Tarjeta de una sección del perfil: icono de color, título, descripción y acción a la derecha. */
export default function SectionCard({ id, icon, title, description, action, children }: Props) {
  return (
    <Paper id={id} variant="outlined" component="section" aria-labelledby={id ? `${id}-title` : undefined} sx={{ borderRadius: 3, p: { xs: 2, sm: 3 }, scrollMarginTop: 88 }}>
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start', mb: 2.5 }}>
        <Box
          aria-hidden
          sx={{
            width: 36,
            height: 36,
            flexShrink: 0,
            borderRadius: 2,
            display: 'grid',
            placeItems: 'center',
            color: 'primary.main',
            bgcolor: 'rgba(var(--mui-palette-primary-mainChannel) / 0.1)',
          }}
        >
          {icon}
        </Box>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography id={id ? `${id}-title` : undefined} variant="subtitle1" component="h2" sx={{ lineHeight: 1.3 }}>
            {title}
          </Typography>
          {description && (
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>
              {description}
            </Typography>
          )}
        </Box>
        {action}
      </Box>
      {children}
    </Paper>
  );
}
