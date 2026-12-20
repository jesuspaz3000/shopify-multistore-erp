'use client';

import type { SessionUser, TenantMembership } from '@erp/contracts';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import PersonOutlineIcon from '@mui/icons-material/PersonOutlined';
import SettingsBrightnessOutlinedIcon from '@mui/icons-material/SettingsBrightnessOutlined';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import Divider from '@mui/material/Divider';
import ListItemIcon from '@mui/material/ListItemIcon';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { useColorScheme } from '@mui/material/styles';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import Link from '@/components/ui/Link';
import UserAvatar from '@/features/account/components/UserAvatar';
import { roleLabel } from '@/features/tenant/role-labels';
import { hardLogout } from '../hard-logout';

type Props = {
  user: SessionUser;
  membership: TenantMembership;
  canSwitchTenant: boolean;
};

const MODES = [
  { value: 'light', label: 'Claro', Icon: LightModeOutlinedIcon },
  { value: 'system', label: 'Sistema', Icon: SettingsBrightnessOutlinedIcon },
  { value: 'dark', label: 'Oscuro', Icon: DarkModeOutlinedIcon },
] as const;

/** Botón de cuenta de la barra superior (foto, nombre y cargo) y su menú: perfil, seguridad, apariencia y salir. */
export default function UserMenu({ user, membership, canSwitchTenant }: Props) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { mode, setMode } = useColorScheme();
  const close = () => setAnchor(null);
  const fullName = `${user.firstName} ${user.lastName}`;
  const role = roleLabel(membership.role);
  const account = `/${membership.slug}/account`;

  const handleLogout = async () => {
    close();
    await hardLogout();
  };

  return (
    <>
      <ButtonBase
        onClick={(e) => setAnchor(e.currentTarget)}
        aria-label="Cuenta de usuario"
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        sx={{
          gap: 1.25,
          p: 0.5,
          pr: { xs: 0.5, md: 1 },
          borderRadius: 999,
          border: 1,
          borderColor: anchor ? 'primary.main' : 'divider',
          transition: 'border-color 120ms, background-color 120ms',
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        <UserAvatar firstName={user.firstName} lastName={user.lastName} avatarUrl={user.avatarUrl} size={32} />
        <Box sx={{ display: { xs: 'none', md: 'block' }, textAlign: 'left', minWidth: 0, maxWidth: 180 }}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 600, lineHeight: 1.25 }}>
            {fullName}
          </Typography>
          <Typography variant="caption" noWrap component="div" sx={{ color: 'text.secondary', lineHeight: 1.25 }}>
            {user.jobTitle ?? role}
          </Typography>
        </Box>
        <ExpandMoreIcon
          fontSize="small"
          sx={{ display: { xs: 'none', md: 'block' }, color: 'text.secondary', transition: 'transform 150ms', transform: anchor ? 'rotate(180deg)' : 'none' }}
        />
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={!!anchor}
        onClose={close}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 300, mt: 1 } } }}
      >
        <Box sx={{ px: 2, pt: 1.5, pb: 2, display: 'flex', gap: 1.5, alignItems: 'center' }}>
          <UserAvatar firstName={user.firstName} lastName={user.lastName} avatarUrl={user.avatarUrl} size={48} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle2" noWrap>
              {fullName}
            </Typography>
            <Typography variant="body2" noWrap sx={{ color: 'text.secondary' }}>
              {user.email}
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5, mt: 0.75, flexWrap: 'wrap' }}>
              <Chip label={`${role} · ${membership.companyName}`} size="small" color="primary" variant="outlined" sx={{ maxWidth: 200 }} />
              {user.isSuperuser && <Chip label="Superadmin" size="small" color="secondary" />}
            </Box>
          </Box>
        </Box>
        <Divider />
        <MenuItem component={Link} href={account} onClick={close} sx={{ mt: 0.75 }}>
          <ListItemIcon>
            <PersonOutlineIcon fontSize="small" />
          </ListItemIcon>
          Mi perfil
        </MenuItem>
        <MenuItem component={Link} href={`${account}#seguridad`} onClick={close}>
          <ListItemIcon>
            <LockOutlinedIcon fontSize="small" />
          </ListItemIcon>
          Contraseña y sesiones
        </MenuItem>
        {canSwitchTenant && (
          <MenuItem component={Link} href="/select-tenant" onClick={close}>
            <ListItemIcon>
              <SwapHorizIcon fontSize="small" />
            </ListItemIcon>
            Cambiar de empresa
          </MenuItem>
        )}
        <Divider />
        <Box sx={{ px: 2, py: 1 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600 }}>
            Apariencia
          </Typography>
          <ToggleButtonGroup
            value={mode ?? null}
            exclusive
            fullWidth
            size="small"
            aria-label="Apariencia"
            onChange={(_, value: (typeof MODES)[number]['value'] | null) => value && setMode(value)}
            sx={{ mt: 0.75 }}
          >
            {MODES.map(({ value, label, Icon }) => (
              <ToggleButton key={value} value={value} sx={{ gap: 0.75, textTransform: 'none', py: 0.5 }}>
                <Icon fontSize="small" />
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {label}
                </Typography>
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        </Box>
        <Divider />
        <MenuItem onClick={handleLogout} sx={{ color: 'error.main', mt: 0.75 }}>
          <ListItemIcon sx={{ color: 'inherit' }}>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Cerrar sesión
        </MenuItem>
      </Menu>
    </>
  );
}
