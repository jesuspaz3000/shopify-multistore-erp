'use client';

import type { AccountSession } from '@erp/contracts';
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined';
import DevicesOutlinedIcon from '@mui/icons-material/DevicesOutlined';
import PhoneIphoneOutlinedIcon from '@mui/icons-material/PhoneIphoneOutlined';
import TerminalOutlinedIcon from '@mui/icons-material/TerminalOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import { Fragment, useState } from 'react';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { revokeOtherSessions, revokeSession } from '../api/account.api';
import { formatDateTime, relativeTime } from '../account-format';
import SectionCard from './SectionCard';

const deviceIcon = (device: string) => {
  if (/iPhone|iPad|Android/.test(device)) return PhoneIphoneOutlinedIcon;
  if (device === 'Cliente de la API') return TerminalOutlinedIcon;
  return ComputerOutlinedIcon;
};

/** Qué se va a cerrar: una sesión o todas las demás. */
type Target = { kind: 'one'; session: AccountSession } | { kind: 'others' };

/** Sesiones abiertas (navegadores y dispositivos) con la opción de cerrarlas. */
export default function SessionsCard({ sessions, onChange }: { sessions: AccountSession[]; onChange: (sessions: AccountSession[]) => void }) {
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  // Momento de referencia para "activa hace…" (fijo durante la visita).
  const [now] = useState(() => Date.now());
  const [target, setTarget] = useState<Target | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const others = sessions.filter((s) => !s.current);

  const confirm = async (t: Target) => {
    setBusy(true);
    setError(null);
    try {
      if (t.kind === 'one') {
        await revokeSession(t.session.id);
        onChange(sessions.filter((s) => s.id !== t.session.id));
        notify(`Sesión cerrada en ${t.session.device}`);
      } else {
        const { revoked } = await revokeOtherSessions();
        onChange(sessions.filter((s) => s.current));
        notify(revoked === 1 ? 'Se cerró 1 sesión' : `Se cerraron ${revoked} sesiones`);
      }
      setTarget(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'No se pudo cerrar la sesión');
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionCard
      icon={<DevicesOutlinedIcon fontSize="small" />}
      title="Sesiones activas"
      description="Dispositivos con tu cuenta abierta. Cierra los que no reconozcas."
      action={
        others.length > 0 && (
          <Button size="small" color="error" variant="outlined" onClick={() => setTarget({ kind: 'others' })} sx={{ display: { xs: 'none', sm: 'inline-flex' }, flexShrink: 0 }}>
            Cerrar las demás
          </Button>
        )
      }
    >
      <Box component="ul" aria-label="Sesiones" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {sessions.map((s, i) => {
          const Icon = deviceIcon(s.device);
          return (
            <Fragment key={s.id}>
              {i > 0 && <Divider component="li" aria-hidden />}
              <Box component="li" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1.5 }}>
                <Box
                  sx={{
                    width: 40,
                    height: 40,
                    flexShrink: 0,
                    borderRadius: 2,
                    display: 'grid',
                    placeItems: 'center',
                    bgcolor: 'action.hover',
                    color: s.current ? 'success.main' : 'text.secondary',
                  }}
                >
                  <Icon fontSize="small" />
                </Box>
                <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {s.device}
                    </Typography>
                    {s.current && <Chip label="Este dispositivo" size="small" color="success" variant="outlined" sx={{ height: 20, fontSize: 11 }} />}
                  </Box>
                  <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
                    {[
                      s.authMethod === 'GOOGLE' ? 'Con Google' : 'Con contraseña',
                      s.ipAddress,
                      hydrated ? (s.current ? `Inició ${formatDateTime(s.createdAt)}` : `Activa ${relativeTime(s.lastSeenAt, now)}`) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Typography>
                </Box>
                {!s.current && (
                  <Button size="small" color="inherit" onClick={() => setTarget({ kind: 'one', session: s })} aria-label={`Cerrar sesión en ${s.device}`} sx={{ flexShrink: 0 }}>
                    Cerrar
                  </Button>
                )}
              </Box>
            </Fragment>
          );
        })}
      </Box>
      {others.length > 0 && (
        <Button fullWidth color="error" variant="outlined" onClick={() => setTarget({ kind: 'others' })} sx={{ display: { sm: 'none' }, mt: 1 }}>
          Cerrar las demás sesiones
        </Button>
      )}
      {others.length === 0 && (
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 1 }}>
          No tienes sesiones abiertas en otros dispositivos.
        </Typography>
      )}

      <ConfirmDialog
        item={target}
        title={(t) => (t.kind === 'one' ? '¿Cerrar esta sesión?' : '¿Cerrar las demás sesiones?')}
        description={(t) =>
          t.kind === 'one'
            ? `Se cerrará tu sesión en ${t.session.device}. Tendrá que volver a iniciar sesión ahí.`
            : `Se cerrarán ${others.length === 1 ? 'la otra sesión' : `las otras ${others.length} sesiones`}. Esta seguirá abierta.`
        }
        confirmLabel="Cerrar sesión"
        busy={busy}
        error={error}
        onConfirm={(t) => void confirm(t)}
        onCancel={() => {
          setTarget(null);
          setError(null);
        }}
      />
    </SectionCard>
  );
}
