'use client';

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Slide from '@mui/material/Slide';
import Typography from '@mui/material/Typography';
import { useEffect } from 'react';
import { DRAWER_WIDTH } from '@/components/layout/layout-sizes';

type Props = {
  /** Hay cambios sin guardar. */
  open: boolean;
  label: string;
  saving: boolean;
  onDiscard: () => void;
};

/**
 * Aviso de cambios sin guardar (como en Shopify): píldora fija (respecto a la ventana, no ocupa espacio).
 * Va dentro del <form>: "Guardar" lo envía. En escritorio queda en la barra superior, centrada en sus 64 px;
 * en pantallas chicas la barra ya está llena (menú y tienda), así que va justo debajo.
 */
export default function UnsavedChangesBar({ open, label, saving, onDiscard }: Props) {
  // Salir de la página (recargar, cerrar) con cambios sin guardar pide confirmación.
  useEffect(() => {
    if (!open) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [open]);

  return (
    <Box
      sx={(t) => ({
        position: 'fixed',
        top: { xs: 64, sm: 72, md: 12 },
        left: { xs: 0, md: DRAWER_WIDTH },
        right: 0,
        zIndex: t.zIndex.appBar + 1,
        display: 'flex',
        justifyContent: 'center',
        px: 2,
        pointerEvents: 'none', // solo la píldora recibe clics, no la franja vacía a sus lados
      })}
    >
      <Slide in={open} direction="down" mountOnEnter unmountOnExit>
        <Paper
          elevation={8}
          role="region"
          aria-label="Cambios sin guardar"
          // Colores opacos e invertidos respecto al tema.
          sx={(t) => ({
            pointerEvents: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            py: 0.5,
            pl: 2,
            pr: 0.5,
            borderRadius: 999,
            bgcolor: 'grey.900',
            color: 'common.white',
            '& .MuiButton-root': { borderRadius: 999, textTransform: 'none', fontWeight: 600, px: 1.75, boxShadow: 'none' },
            ...t.applyStyles('dark', { bgcolor: 'grey.100', color: 'grey.900' }),
          })}
        >
          <Typography variant="body2" sx={{ fontWeight: 500, mr: 0.75, whiteSpace: 'nowrap' }}>
            {label}
          </Typography>
          <Button
            size="small"
            onClick={onDiscard}
            disabled={saving}
            sx={(t) => ({
              bgcolor: 'grey.800',
              color: 'common.white',
              '&:hover': { bgcolor: 'grey.700' },
              ...t.applyStyles('dark', { bgcolor: 'grey.300', color: 'grey.900', '&:hover': { bgcolor: 'grey.400' } }),
            })}
          >
            Descartar
          </Button>
          <Button
            size="small"
            type="submit"
            variant="contained"
            loading={saving}
            sx={(t) => ({
              bgcolor: 'common.white',
              color: 'grey.900',
              '&:hover': { bgcolor: 'grey.200', boxShadow: 'none' },
              ...t.applyStyles('dark', { bgcolor: 'grey.900', color: 'common.white', '&:hover': { bgcolor: 'grey.800' } }),
            })}
          >
            Guardar
          </Button>
        </Paper>
      </Slide>
    </Box>
  );
}
