'use client';

import { type GrowthTraffic, trafficTypeLabel } from '@erp/contracts';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import HelpOutlineIcon from '@mui/icons-material/HelpCenterOutlined';
import SearchIcon from '@mui/icons-material/Search';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Grid from '@mui/material/Grid';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { money } from '../growth-format';

const ICONS: Record<string, typeof StorefrontOutlinedIcon> = { direct: StorefrontOutlinedIcon, organic: SearchIcon, paid: CampaignOutlinedIcon };

const sessionsText = (n: number) => `${n.toLocaleString('es')} ${n === 1 ? 'sesión' : 'sesiones'}`;

/** "Sesiones por tipo de tráfico" (barra repartida) y, al lado, las sesiones y ventas del tipo elegido. */
export default function TrafficCards({ traffic, currency }: { traffic: GrowthTraffic[]; currency: string | null }) {
  const theme = useTheme();
  const palette = [theme.palette.info.main, theme.palette.secondary.main, theme.palette.success.main, theme.palette.warning.main, theme.palette.grey[500]];
  const colorOf = (i: number) => palette[i % palette.length]!;
  const total = traffic.reduce((s, t) => s + t.sessions, 0);
  const [picked, setPicked] = useState(traffic[0]?.type ?? null);
  const index = Math.max(0, traffic.findIndex((t) => t.type === picked));
  const selected = traffic[index] ?? null;
  const Icon = (selected && ICONS[selected.type]) ?? HelpOutlineIcon;

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12, md: 6 }}>
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, height: '100%' }}>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>
            Sesiones por tipo de tráfico
          </Typography>
          {total === 0 ? (
            <Typography variant="body2" sx={{ color: 'text.secondary', py: 3 }}>
              No hubo sesiones en este periodo.
            </Typography>
          ) : (
            <>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 2, mb: 2 }}>
                {traffic.map((t, i) => (
                  <ButtonBase
                    key={t.type}
                    onClick={() => setPicked(t.type)}
                    aria-pressed={t.type === selected?.type}
                    sx={{ borderRadius: 1, px: 0.5, py: 0.25, textAlign: 'left', outline: t.type === selected?.type ? 1 : 0, outlineColor: 'divider' }}
                  >
                    <Box>
                      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                        <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: colorOf(i) }} />
                        <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                          {trafficTypeLabel(t.type)}
                        </Typography>
                      </Stack>
                      <Typography variant="body2" sx={{ fontWeight: 600, pl: 2 }}>
                        {t.sessions.toLocaleString('es')}
                      </Typography>
                    </Box>
                  </ButtonBase>
                ))}
              </Stack>
              <Stack direction="row" sx={{ height: 48, borderRadius: 1, overflow: 'hidden', gap: '2px' }}>
                {traffic.map((t, i) =>
                  t.sessions > 0 ? (
                    <Tooltip key={t.type} title={`${trafficTypeLabel(t.type)}: ${sessionsText(t.sessions)}`}>
                      <Box
                        onClick={() => setPicked(t.type)}
                        sx={{ flexGrow: t.sessions, flexBasis: 0, minWidth: 6, bgcolor: colorOf(i), cursor: 'pointer', opacity: t.type === selected?.type ? 1 : 0.7 }}
                      />
                    </Tooltip>
                  ) : null,
                )}
              </Stack>
            </>
          )}
        </Paper>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 3, height: '100%', minHeight: 160, display: 'flex', flexDirection: 'column' }}>
          {selected ? (
            <>
              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Icon fontSize="small" sx={{ color: 'text.secondary' }} />
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {trafficTypeLabel(selected.type)}
                  </Typography>
                </Stack>
                <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                  {sessionsText(selected.sessions)}
                </Typography>
              </Stack>
              <Box sx={{ flex: 1 }} />
              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                Ventas atribuidas{selected.orders ? ` · ${selected.orders.toLocaleString('es')} ${selected.orders === 1 ? 'pedido' : 'pedidos'}` : ''}
              </Typography>
              <Typography variant="h5" component="p" sx={{ fontWeight: 600 }}>
                {money(selected.sales, currency)}
              </Typography>
            </>
          ) : (
            <Typography variant="body2" sx={{ color: 'text.secondary', m: 'auto' }}>
              Sin tráfico para mostrar.
            </Typography>
          )}
        </Paper>
      </Grid>
    </Grid>
  );
}
