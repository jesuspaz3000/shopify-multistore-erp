'use client';

import type { TenantMembership } from '@erp/contracts';
import UnfoldMoreIcon from '@mui/icons-material/UnfoldMore';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import Link from '@/components/ui/Link';
import { roleLabel } from '@/features/tenant/role-labels';

/** "Yisus Lab" -> "YL"; "yisuslab" -> "YI". */
export const companyInitials = (name: string) => {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? '').slice(0, 2);
  return letters.toUpperCase();
};

/**
 * Cabecera del menú lateral: marca de la empresa (iniciales sobre el degradado de la marca), nombre y el rol del
 * usuario en ella. Con más de una empresa es un botón para cambiar de empresa.
 */
export default function SidebarBrand({ membership, canSwitchTenant }: { membership: TenantMembership; canSwitchTenant: boolean }) {
  const content = (
    <>
      <Box
        aria-hidden
        sx={{
          width: 36,
          height: 36,
          flexShrink: 0,
          borderRadius: 2,
          display: 'grid',
          placeItems: 'center',
          color: '#fff',
          fontWeight: 700,
          fontSize: 14,
          letterSpacing: '0.02em',
          background: 'linear-gradient(135deg, #6366F1 0%, #0D9488 100%)',
          boxShadow: '0 4px 12px -4px rgba(79, 70, 229, 0.55)',
        }}
      >
        {companyInitials(membership.companyName)}
      </Box>
      <Box sx={{ minWidth: 0, flexGrow: 1, textAlign: 'left' }}>
        <Typography variant="subtitle2" noWrap sx={{ fontWeight: 700, lineHeight: 1.3 }}>
          {membership.companyName}
        </Typography>
        <Typography variant="caption" noWrap component="div" sx={{ color: 'text.secondary', lineHeight: 1.3 }}>
          {roleLabel(membership.role)} · Shopify ERP
        </Typography>
      </Box>
      {canSwitchTenant && <UnfoldMoreIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
    </>
  );

  const box = { display: 'flex', alignItems: 'center', gap: 1.25, width: '100%', px: 1.25, py: 1, borderRadius: 2.5 } as const;

  return (
    <Box sx={{ height: { xs: 56, sm: 64 }, display: 'flex', alignItems: 'center', px: 1, borderBottom: 1, borderColor: 'divider' }}>
      {canSwitchTenant ? (
        <ButtonBase component={Link} href="/select-tenant" aria-label="Cambiar de empresa" sx={{ ...box, '&:hover': { bgcolor: 'action.hover' } }}>
          {content}
        </ButtonBase>
      ) : (
        <Box sx={box}>{content}</Box>
      )}
    </Box>
  );
}
