'use client';

import type { MeResponse, TenantMembership } from '@erp/contracts';
import MenuIcon from '@mui/icons-material/Menu';
import Alert from '@mui/material/Alert';
import AppBar from '@mui/material/AppBar';
import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Snackbar from '@mui/material/Snackbar';
import Toolbar from '@mui/material/Toolbar';
import Typography from '@mui/material/Typography';
import { useParams, usePathname, useRouter } from 'next/navigation';
import { startTransition, useOptimistic, useState } from 'react';
import ColorModeToggle from '@/components/ui/ColorModeToggle';
import UserMenu from '@/features/auth/components/UserMenu';
import ShopSwitcher, { ALL_SHOPS } from '@/features/shop-switcher/components/ShopSwitcher';
import type { ShopOption } from '@/features/shop-switcher/types';
import { useUiStore } from '@/stores/UiStoreProvider';
import { DRAWER_WIDTH } from './layout-sizes';
import NavigationSkeleton from './NavigationSkeleton';
import Sidebar from './Sidebar';

type AppShellProps = {
  me: MeResponse;
  membership: TenantMembership;
  /** Tiendas visibles para el usuario (selector de tienda). */
  shops: ShopOption[];
  children: React.ReactNode;
};

/** Estructura del dashboard: menú lateral + barra superior + contenido. */
export default function AppShell({ me, membership, shops, children }: AppShellProps) {
  const params = useParams<{ shop?: string }>();
  const shop = params.shop ?? ALL_SHOPS;
  const router = useRouter();
  const pathname = usePathname();
  // usePathname cambia recién cuando responde el servidor. Desde el click se usa la ruta de destino: el menú se
  // despliega al instante y el contenido pasa a skeleton. Al terminar la transición (o si falla) vuelve a la real.
  const [targetPath, setTargetPath] = useOptimistic(pathname);
  const navigating = targetPath !== pathname;
  const navigate = (href: string) =>
    startTransition(() => {
      setTargetPath(href);
      router.push(href);
    });
  const mobileNavOpen = useUiStore((s) => s.mobileNavOpen);
  const setMobileNavOpen = useUiStore((s) => s.setMobileNavOpen);
  const toggleMobileNav = useUiStore((s) => s.toggleMobileNav);
  const notice = useUiStore((s) => s.notice);
  const clearNotice = useUiStore((s) => s.clearNotice);
  // Se conserva el último aviso mientras se desvanece (si no, sale vacío durante la animación de cierre).
  const [shown, setShown] = useState(notice);
  if (notice && notice !== shown) setShown(notice);

  const drawerContent = (
    <>
      <Toolbar sx={{ px: 2.5 }}>
        <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700 }}>
          {membership.companyName}
        </Typography>
      </Toolbar>
      <Sidebar
        tenant={membership.slug}
        shop={shop}
        pathname={targetPath}
        onNavigate={navigate}
        onLinkClick={() => setMobileNavOpen(false)}
      />
    </>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100dvh' }}>
      <AppBar
        position="fixed"
        color="inherit"
        elevation={0}
        sx={{ width: { md: `calc(100% - ${DRAWER_WIDTH}px)` }, ml: { md: `${DRAWER_WIDTH}px` }, borderBottom: 1, borderColor: 'divider' }}
      >
        <Toolbar sx={{ gap: 1.5 }}>
          <IconButton edge="start" onClick={toggleMobileNav} aria-label="Abrir menú" sx={{ display: { md: 'none' } }}>
            <MenuIcon />
          </IconButton>
          <ShopSwitcher tenant={membership.slug} shop={shop} shops={shops} />
          <Box sx={{ flexGrow: 1 }} />
          <ColorModeToggle />
          <UserMenu user={me.user} companyName={membership.companyName} canSwitchTenant={me.memberships.length > 1} />
        </Toolbar>
      </AppBar>

      <Box component="aside" sx={{ width: { md: DRAWER_WIDTH }, flexShrink: { md: 0 } }}>
        {/* Móvil: menú temporal */}
        <Drawer
          variant="temporary"
          open={mobileNavOpen}
          onClose={() => setMobileNavOpen(false)}
          sx={{ display: { xs: 'block', md: 'none' }, '& .MuiDrawer-paper': { width: DRAWER_WIDTH } }}
        >
          {drawerContent}
        </Drawer>
        {/* Escritorio: menú fijo */}
        <Drawer
          variant="permanent"
          open
          sx={{ display: { xs: 'none', md: 'block' }, '& .MuiDrawer-paper': { width: DRAWER_WIDTH, boxSizing: 'border-box' } }}
        >
          {drawerContent}
        </Drawer>
      </Box>

      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, bgcolor: 'background.default' }}>
        <Toolbar />
        <Box sx={{ p: { xs: 2, sm: 3 } }}>
          {navigating && <NavigationSkeleton path={targetPath} />}
          {/* Se oculta, no se desmonta: conserva su estado si la navegación no se completa. */}
          <Box sx={{ display: navigating ? 'none' : 'block' }}>{children}</Box>
        </Box>
      </Box>

      {/* Aviso global arriba al centro; vive aquí para sobrevivir a navegaciones y router.refresh(). */}
      <Snackbar
        key={shown?.id}
        open={!!notice}
        autoHideDuration={4000}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        onClose={(_, reason) => reason !== 'clickaway' && clearNotice()}
      >
        {shown ? (
          <Alert severity={shown.severity} variant="filled" onClose={clearNotice} sx={{ boxShadow: 3, alignItems: 'center' }}>
            {shown.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
