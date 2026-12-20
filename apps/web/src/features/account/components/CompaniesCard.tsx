'use client';

import type { TenantMembership } from '@erp/contracts';
import ApartmentOutlinedIcon from '@mui/icons-material/ApartmentOutlined';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Chip from '@mui/material/Chip';
import Typography from '@mui/material/Typography';
import Link from '@/components/ui/Link';
import { companyInitials } from '@/components/layout/SidebarBrand';
import { roleLabel } from '@/features/tenant/role-labels';
import SectionCard from './SectionCard';

/** Empresas a las que pertenece el usuario, con su rol en cada una. */
export default function CompaniesCard({ memberships, current }: { memberships: TenantMembership[]; current: string }) {
  return (
    <SectionCard icon={<ApartmentOutlinedIcon fontSize="small" />} title="Mis empresas" description="Tu rol lo asigna el dueño o un administrador.">
      <Box sx={{ display: 'grid', gap: 1 }}>
        {memberships.map((m) => {
          const isCurrent = m.slug === current;
          return (
            <ButtonBase
              key={m.tenantId}
              component={Link}
              href={`/${m.slug}/all`}
              sx={{
                display: 'flex',
                gap: 1.25,
                p: 1.25,
                borderRadius: 2,
                border: 1,
                borderColor: isCurrent ? 'primary.main' : 'divider',
                justifyContent: 'flex-start',
                textAlign: 'left',
                '&:hover': { bgcolor: 'action.hover' },
              }}
            >
              <Box
                aria-hidden
                sx={{
                  width: 32,
                  height: 32,
                  flexShrink: 0,
                  borderRadius: 1.5,
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#fff',
                  background: 'linear-gradient(135deg, #6366F1 0%, #0D9488 100%)',
                }}
              >
                {companyInitials(m.companyName)}
              </Box>
              <Box sx={{ minWidth: 0, flexGrow: 1 }}>
                <Typography variant="body2" noWrap sx={{ fontWeight: 600 }}>
                  {m.companyName}
                </Typography>
                <Typography variant="caption" component="div" sx={{ color: 'text.secondary' }}>
                  {roleLabel(m.role)}
                </Typography>
              </Box>
              {isCurrent ? <Chip label="Actual" size="small" color="primary" sx={{ height: 22 }} /> : <ChevronRightIcon fontSize="small" sx={{ color: 'text.secondary' }} />}
            </ButtonBase>
          );
        })}
      </Box>
    </SectionCard>
  );
}
