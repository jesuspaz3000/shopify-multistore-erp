'use client';

import type { AccountProfile, AccountSession, TenantMembership } from '@erp/contracts';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import AppearanceCard from './AppearanceCard';
import CompaniesCard from './CompaniesCard';
import PasswordCard from './PasswordCard';
import ProfileForm from './ProfileForm';
import ProfileHeader from './ProfileHeader';
import SessionsCard from './SessionsCard';

type Props = {
  profile: AccountProfile;
  sessions: AccountSession[];
  memberships: TenantMembership[];
  membership: TenantMembership;
};

/** Mi perfil: portada, datos personales, contraseña, sesiones, empresas y apariencia. */
export default function AccountView({ profile: initialProfile, sessions: initialSessions, memberships, membership }: Props) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [sessions, setSessions] = useState(initialSessions);

  // Nombre, cargo y foto también se ven en la barra superior: se vuelve a pedir la sesión al servidor.
  const updateProfile = (next: AccountProfile) => {
    setProfile(next);
    router.refresh();
  };

  // Llegada desde el menú "Contraseña y sesiones" (#seguridad): la sección aparece cuando ya cargó la página.
  useEffect(() => {
    if (window.location.hash === '#seguridad') document.getElementById('seguridad')?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  return (
    <Stack spacing={3}>
      <ProfileHeader profile={profile} membership={membership} onChange={updateProfile} />
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 2fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
        <Stack spacing={3}>
          <ProfileForm profile={profile} onChange={updateProfile} />
          <PasswordCard
            hasPassword={profile.hasPassword}
            google={profile.google}
            onChanged={() => {
              setProfile((p) => ({ ...p, hasPassword: true }));
              setSessions((list) => list.filter((s) => s.current));
            }}
          />
          <SessionsCard sessions={sessions} onChange={setSessions} />
        </Stack>
        <Stack spacing={3}>
          <CompaniesCard memberships={memberships} current={membership.slug} />
          <AppearanceCard />
        </Stack>
      </Box>
    </Stack>
  );
}
