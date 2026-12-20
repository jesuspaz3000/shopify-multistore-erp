'use client';

import { AVATAR_MAX_BYTES, type AccountProfile, type TenantMembership } from '@erp/contracts';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import IconButton from '@mui/material/IconButton';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import { roleLabel } from '@/features/tenant/role-labels';
import { ApiError } from '@/lib/http';
import { useHydrated } from '@/lib/use-hydrated';
import { useUiStore } from '@/stores/UiStoreProvider';
import { removeAvatar, uploadAvatar } from '../api/account.api';
import { formatDate } from '../account-format';
import UserAvatar from './UserAvatar';

const ACCEPT = 'image/jpeg,image/png,image/webp';

type Props = {
  profile: AccountProfile;
  membership: TenantMembership;
  onChange: (profile: AccountProfile) => void;
};

/** Portada del perfil: foto (subir / quitar), nombre, cargo y datos de la cuenta. */
export default function ProfileHeader({ profile, membership, onChange }: Props) {
  const notify = useUiStore((s) => s.notify);
  const hydrated = useHydrated();
  const input = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<AccountProfile>, done: string) => {
    setBusy(true);
    try {
      onChange(await action());
      notify(done);
    } catch (error) {
      notify(error instanceof ApiError ? error.message : 'No se pudo actualizar la foto', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) return notify('Usa una imagen JPG, PNG o WebP', 'error');
    if (file.size > AVATAR_MAX_BYTES) return notify('La imagen pesa más de 5 MB', 'error');
    void run(() => uploadAvatar(file), 'Foto de perfil actualizada');
  };

  const openPicker = () => {
    setMenu(null);
    input.current?.click();
  };

  return (
    <Paper variant="outlined" sx={{ borderRadius: 3, overflow: 'hidden' }}>
      <Box
        aria-hidden
        sx={{
          height: { xs: 72, sm: 96 },
          background: 'linear-gradient(120deg, #4F46E5 0%, #7C3AED 45%, #0D9488 100%)',
          opacity: 0.92,
        }}
      />
      <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2.5, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: { xs: 1.5, sm: 2.5 }, alignItems: { sm: 'flex-end' } }}>
        <Box sx={{ position: 'relative', mt: { xs: -5, sm: -6 }, width: 'fit-content' }}>
          <UserAvatar
            firstName={profile.firstName}
            lastName={profile.lastName}
            avatarUrl={profile.avatarUrl}
            size={104}
            sx={{ border: 4, borderColor: 'background.paper', fontSize: 36 }}
          />
          {busy && (
            <Box sx={{ position: 'absolute', inset: 4, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: 'rgba(0,0,0,0.45)' }}>
              <CircularProgress size={28} sx={{ color: '#fff' }} />
            </Box>
          )}
          <Tooltip title="Cambiar foto">
            <IconButton
              size="small"
              aria-label="Cambiar foto de perfil"
              disabled={busy}
              onClick={(e) => (profile.avatarUrl ? setMenu(e.currentTarget) : openPicker())}
              sx={{
                position: 'absolute',
                right: 2,
                bottom: 6,
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                border: 3,
                borderColor: 'background.paper',
                borderRadius: '50%',
                '&:hover': { bgcolor: 'primary.dark' },
              }}
            >
              <PhotoCameraOutlinedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          <input ref={input} type="file" accept={ACCEPT} hidden onChange={handleFile} aria-label="Archivo de la foto de perfil" />
          <Menu anchorEl={menu} open={!!menu} onClose={() => setMenu(null)}>
            <MenuItem onClick={openPicker}>
              <ListItemIcon>
                <UploadOutlinedIcon fontSize="small" />
              </ListItemIcon>
              Subir otra foto
            </MenuItem>
            <MenuItem
              onClick={() => {
                setMenu(null);
                void run(removeAvatar, 'Foto de perfil quitada');
              }}
              sx={{ color: 'error.main' }}
            >
              <ListItemIcon sx={{ color: 'inherit' }}>
                <DeleteOutlineIcon fontSize="small" />
              </ListItemIcon>
              Quitar foto
            </MenuItem>
          </Menu>
        </Box>

        <Box sx={{ minWidth: 0, flexGrow: 1, pb: { sm: 0.5 } }}>
          <Typography variant="h5" component="h1" noWrap>
            {profile.firstName} {profile.lastName}
          </Typography>
          <Typography variant="body2" sx={{ color: 'text.secondary' }} noWrap>
            {[profile.jobTitle, profile.email].filter(Boolean).join(' · ')}
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1.25 }}>
            <Chip size="small" color="primary" label={`${roleLabel(membership.role)} en ${membership.companyName}`} />
            {profile.emailVerified && <Chip size="small" variant="outlined" color="success" icon={<VerifiedOutlinedIcon />} label="Correo verificado" />}
            {profile.isSuperuser && <Chip size="small" color="secondary" label="Superadmin" />}
            {hydrated && <Chip size="small" variant="outlined" icon={<CalendarMonthOutlinedIcon />} label={`Miembro desde ${formatDate(profile.createdAt)}`} />}
          </Box>
        </Box>
      </Box>
    </Paper>
  );
}
