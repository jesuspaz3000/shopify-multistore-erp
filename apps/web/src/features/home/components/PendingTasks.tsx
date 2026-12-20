import type { HomeOverview } from '@erp/contracts';
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import Link from '@/components/ui/Link';
import { homeTasks } from '../home-tasks';
import HomeCard from './HomeCard';

type Props = { data: HomeOverview; shopPath: string; settingsPath: string };

/** Lo que hay que atender hoy, con enlace a la lista ya filtrada. */
export default function PendingTasks({ data, shopPath, settingsPath }: Props) {
  const tasks = homeTasks(data, shopPath, settingsPath);
  return (
    <HomeCard title="Pendientes">
      {data.orders?.failed.map((f) => (
        <Alert key={f.id} severity="warning" sx={{ mb: 1 }}>
          {f.name}: no se pudieron revisar sus pedidos en Shopify. {f.message}
        </Alert>
      ))}
      {tasks.length === 0 ? (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'success.main', py: 1 }}>
          <CheckCircleOutlineOutlinedIcon fontSize="small" />
          <Typography variant="body2">Todo al día: no hay nada pendiente.</Typography>
        </Stack>
      ) : (
        <List disablePadding sx={{ mx: -1 }}>
          {tasks.map((t) => (
            <ListItemButton key={t.key} component={Link} href={t.href} sx={{ borderRadius: 2, py: 1 }} data-testid="home-task">
              <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: `${t.tone}.main`, mr: 1.5, flexShrink: 0 }} aria-hidden />
              <ListItemText primary={t.label} slotProps={{ primary: { variant: 'body2', sx: { fontWeight: 500 } } }} />
              <ChevronRightIcon fontSize="small" sx={{ color: 'text.secondary' }} />
            </ListItemButton>
          ))}
        </List>
      )}
    </HomeCard>
  );
}
