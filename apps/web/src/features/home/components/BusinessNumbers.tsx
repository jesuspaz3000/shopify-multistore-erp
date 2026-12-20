import type { HomeOverview } from '@erp/contracts';
import PeopleOutlineIcon from '@mui/icons-material/PeopleAltOutlined';
import SellOutlinedIcon from '@mui/icons-material/SellOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import type { ElementType } from 'react';
import Link from '@/components/ui/Link';
import HomeCard from './HomeCard';

type Props = { data: HomeOverview; shopPath: string; tenantPath: string };

/** Números del ERP: tiendas, productos, clientes y bodegas (solo lo que el rol puede ver). */
export default function BusinessNumbers({ data, shopPath, tenantPath }: Props) {
  const items: { label: string; value: number; detail?: string; href: string; icon: ElementType }[] = [];
  if (data.products) {
    items.push({ label: 'Productos', value: data.products.total, detail: `${data.products.active.toLocaleString('es')} activos`, href: `${shopPath}/products`, icon: SellOutlinedIcon });
  }
  if (data.customers) items.push({ label: 'Clientes', value: data.customers.total, href: `${shopPath}/customers`, icon: PeopleOutlineIcon });
  if (data.locations) items.push({ label: 'Bodegas', value: data.locations.total, href: `${tenantPath}/settings/locations`, icon: WarehouseOutlinedIcon });
  items.push({
    label: 'Tiendas',
    value: data.shops.total,
    detail: data.shops.total ? `${data.shops.connected} conectada${data.shops.connected === 1 ? '' : 's'}` : undefined,
    href: `${tenantPath}/settings/shops`,
    icon: StorefrontOutlinedIcon,
  });

  return (
    <HomeCard title="Tu negocio">
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, mx: -0.5 }}>
        {items.map(({ label, value, detail, href, icon: Icon }) => (
          <ButtonBase
            key={label}
            component={Link}
            href={href}
            data-testid="home-number"
            sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 1.25, p: 1, borderRadius: 2, textAlign: 'left', '&:hover': { bgcolor: 'action.hover' } }}
          >
            <Icon fontSize="small" sx={{ color: 'primary.main', mt: 0.25 }} />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block' }}>
                {label}
              </Typography>
              <Typography variant="h6" component="p" sx={{ fontWeight: 600, lineHeight: 1.3 }}>
                {value.toLocaleString('es')}
              </Typography>
              {detail && (
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {detail}
                </Typography>
              )}
            </Box>
          </ButtonBase>
        ))}
      </Box>
    </HomeCard>
  );
}
