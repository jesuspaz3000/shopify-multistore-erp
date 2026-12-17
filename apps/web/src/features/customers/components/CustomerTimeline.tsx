'use client';

import type { CustomerTimelineEvent } from '@erp/contracts';
import DeleteOutlinedIcon from '@mui/icons-material/DeleteOutlined';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useHydrated } from '@/lib/use-hydrated';
import CommentContent from './CommentContent';

type Props = {
  events: CustomerTimelineEvent[];
  /** Tienda del cliente (para "se trajo de …"). */
  shopName: string | null;
  tenant: string;
  customerId: number;
  /** "/{tenant}/{shop}": base de los enlaces de los comentarios. */
  basePath: string;
  /** Borra un comentario propio. */
  onDeleteComment?: (commentId: number) => void;
  /** Comentario que se está borrando (deshabilita su botón). */
  deletingId?: number | null;
};

const eventKey = (e: CustomerTimelineEvent) => (e.comment ? `c-${e.comment.id}` : `${e.kind}-${e.at}`);

function eventText(e: CustomerTimelineEvent, shopName: string | null): string {
  const shop = shopName ? ` (${shopName})` : '';
  switch (e.kind) {
    case 'CREATED':
      return `${e.user ?? 'Alguien'} creó este cliente en el ERP.`;
    case 'UPDATED':
      return `${e.user ?? 'Alguien'} editó este cliente.`;
    case 'IMPORTED':
      return `Se trajo este cliente de Shopify${shop}.`;
    case 'PUSHED':
      return `Se enviaron los últimos cambios a Shopify${shop}.`;
    case 'COMMENT':
      return e.user ?? 'Alguien';
  }
}

/** Hechos agrupados por día, lo más reciente arriba (como la cronología de Shopify). */
export default function CustomerTimeline({ events, shopName, tenant, customerId, basePath, onDeleteComment, deletingId = null }: Props) {
  // Fechas y horas en la zona horaria del navegador: solo ya hidratado.
  const hydrated = useHydrated();
  if (events.length === 0) {
    return (
      <Typography variant="body2" sx={{ color: 'text.secondary' }}>
        Todavía no hay actividad.
      </Typography>
    );
  }
  if (!hydrated) {
    return (
      <Stack spacing={1}>
        {events.slice(0, 3).map((e) => (
          <Skeleton key={eventKey(e)} variant="text" />
        ))}
      </Stack>
    );
  }

  const thisYear = new Date().getFullYear();
  const dayLabel = (d: Date) =>
    d.toLocaleDateString('es', { day: 'numeric', month: 'long', ...(d.getFullYear() === thisYear ? {} : { year: 'numeric' }) });
  const groups: { day: string; items: CustomerTimelineEvent[] }[] = [];
  for (const e of events) {
    const day = dayLabel(new Date(e.at));
    const last = groups.at(-1);
    if (last?.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }

  return (
    <Box sx={{ position: 'relative', pl: 3 }}>
      {/* Línea vertical de la cronología. */}
      <Box sx={{ position: 'absolute', left: 7, top: 4, bottom: 4, width: 2, bgcolor: 'divider', borderRadius: 1 }} />
      <Stack spacing={2}>
        {groups.map((g) => (
          <Box key={g.day}>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 1 }}>
              {g.day}
            </Typography>
            <Stack spacing={1.25}>
              {g.items.map((e) => (
                <Stack key={eventKey(e)} direction="row" spacing={1.5} sx={{ alignItems: 'baseline', position: 'relative' }}>
                  <Box
                    sx={{
                      position: 'absolute',
                      left: -21,
                      top: 6,
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      bgcolor: 'text.primary',
                      border: 2,
                      borderColor: 'background.paper',
                    }}
                  />
                  {e.comment ? (
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {eventText(e, shopName)}
                      </Typography>
                      <Paper variant="outlined" sx={{ mt: 0.5, px: 1.5, py: 1, borderRadius: 2, display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                        <CommentContent tenant={tenant} customerId={customerId} basePath={basePath} comment={e.comment} />
                        {e.comment.mine && onDeleteComment && (
                          <Tooltip title="Eliminar comentario">
                            <span>
                              <IconButton
                                size="small"
                                aria-label="Eliminar comentario"
                                disabled={deletingId === e.comment.id}
                                onClick={() => onDeleteComment(e.comment!.id)}
                                sx={{ mt: -0.5, mr: -0.75 }}
                              >
                                <DeleteOutlinedIcon fontSize="small" />
                              </IconButton>
                            </span>
                          </Tooltip>
                        )}
                      </Paper>
                    </Box>
                  ) : (
                    <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>
                      {eventText(e, shopName)}
                    </Typography>
                  )}
                  <Typography variant="caption" sx={{ color: 'text.secondary', flexShrink: 0 }}>
                    {new Date(e.at).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}
                  </Typography>
                </Stack>
              ))}
            </Stack>
          </Box>
        ))}
      </Stack>
    </Box>
  );
}
