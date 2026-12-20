// Estilos por componente. Con cssVariables, los colores salen de theme.vars (cambian solos con el modo claro/oscuro)
// y lo propio del modo oscuro va en theme.applyStyles('dark', ...).
import type { Components, Theme } from '@mui/material/styles';

// Con cssVariables activado theme.vars siempre existe; el tipo lo marca opcional.
const vars = (theme: Theme) => theme.vars as NonNullable<Theme['vars']>;
const tint = (channel: string, opacity: number) => `rgba(${channel} / ${opacity})`;

export const components: Components<Theme> = {
  MuiCssBaseline: {
    styleOverrides: {
      body: { WebkitFontSmoothing: 'antialiased', MozOsxFontSmoothing: 'grayscale' },
    },
  },
  MuiButton: {
    defaultProps: { disableElevation: true },
    styleOverrides: {
      root: { borderRadius: 8, paddingInline: 14 },
      sizeSmall: { paddingInline: 10 },
    },
  },
  MuiIconButton: {
    styleOverrides: { root: { borderRadius: 8 } },
  },
  MuiPaper: {
    styleOverrides: {
      outlined: ({ theme }) => ({ borderColor: vars(theme).palette.divider }),
      elevation: ({ theme }) => ({
        ...theme.applyStyles('dark', { backgroundImage: 'none' }),
      }),
    },
  },
  MuiCard: {
    defaultProps: { variant: 'outlined' },
    styleOverrides: { root: { borderRadius: 12 } },
  },
  MuiAppBar: {
    styleOverrides: {
      root: ({ theme }) => ({
        backgroundColor: tint(vars(theme).palette.background.paperChannel, 0.82),
        backdropFilter: 'saturate(180%) blur(10px)',
        backgroundImage: 'none',
      }),
    },
  },
  MuiDrawer: {
    styleOverrides: {
      paper: ({ theme }) => ({
        borderRightColor: vars(theme).palette.divider,
        backgroundImage: 'none',
        backgroundColor: vars(theme).palette.background.paper,
        ...theme.applyStyles('dark', { backgroundColor: '#0E1117' }),
      }),
    },
  },
  MuiListItemButton: {
    styleOverrides: {
      root: ({ theme }) => ({
        borderRadius: 8,
        '&.Mui-selected': {
          backgroundColor: tint(vars(theme).palette.primary.mainChannel, 0.1),
          color: vars(theme).palette.primary.main,
          '& .MuiListItemIcon-root': { color: vars(theme).palette.primary.main },
          '& .MuiListItemText-primary': { fontWeight: 600 },
          '&:hover': { backgroundColor: tint(vars(theme).palette.primary.mainChannel, 0.14) },
        },
      }),
    },
  },
  MuiListItemIcon: {
    styleOverrides: { root: ({ theme }) => ({ minWidth: 36, color: vars(theme).palette.text.secondary }) },
  },
  MuiListSubheader: {
    styleOverrides: {
      root: ({ theme }) => ({
        fontSize: '0.6875rem',
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: vars(theme).palette.text.disabled,
      }),
    },
  },
  MuiTableCell: {
    styleOverrides: {
      root: ({ theme }) => ({ borderBottomColor: vars(theme).palette.divider }),
      head: ({ theme }) => ({
        fontWeight: 600,
        fontSize: '0.8125rem',
        color: vars(theme).palette.text.secondary,
        backgroundColor: tint(vars(theme).palette.text.primaryChannel, 0.025),
      }),
    },
  },
  MuiChip: {
    styleOverrides: { root: { borderRadius: 6, fontWeight: 500 } },
  },
  MuiOutlinedInput: {
    styleOverrides: { root: { borderRadius: 8 } },
  },
  MuiTab: {
    styleOverrides: { root: { textTransform: 'none', fontWeight: 600, minHeight: 44 } },
  },
  MuiTabs: {
    styleOverrides: { indicator: { height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3 } },
  },
  MuiMenu: {
    styleOverrides: {
      paper: ({ theme }) => ({
        borderRadius: 12,
        border: `1px solid ${vars(theme).palette.divider}`,
        boxShadow: '0 12px 32px -8px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.06)',
        ...theme.applyStyles('dark', { boxShadow: '0 12px 32px -8px rgba(0, 0, 0, 0.6)' }),
      }),
      list: { paddingBlock: 6 },
    },
  },
  MuiMenuItem: {
    styleOverrides: { root: { borderRadius: 6, marginInline: 6, minHeight: 38 } },
  },
  MuiDialog: {
    styleOverrides: { paper: { borderRadius: 14, backgroundImage: 'none' } },
  },
  MuiAlert: {
    styleOverrides: { root: { borderRadius: 10 } },
  },
  MuiTooltip: {
    styleOverrides: { tooltip: { borderRadius: 6, fontSize: '0.75rem' } },
  },
  MuiAvatar: {
    styleOverrides: { root: { fontWeight: 600 } },
  },
  MuiLinearProgress: {
    styleOverrides: { root: { borderRadius: 4 } },
  },
};
