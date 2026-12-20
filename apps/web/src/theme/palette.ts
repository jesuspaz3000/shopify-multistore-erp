// Paleta de colores (claro / oscuro). Índigo como color de marca, verde azulado como acento y grises "slate"
// (levemente azulados) en vez de blanco y negro puros: más descanso visual y jerarquía en tablas y tarjetas.
import type { ColorSystemOptions } from '@mui/material/styles';

export const BRAND = {
  primary: '#4F46E5',
  primaryLight: '#818CF8',
  primaryDark: '#3730A3',
  secondary: '#0D9488',
  secondaryLight: '#2DD4BF',
};

export const lightScheme: ColorSystemOptions = {
  palette: {
    primary: { main: BRAND.primary, light: BRAND.primaryLight, dark: BRAND.primaryDark, contrastText: '#FFFFFF' },
    secondary: { main: BRAND.secondary, light: BRAND.secondaryLight, dark: '#0F766E', contrastText: '#FFFFFF' },
    success: { main: '#16A34A', light: '#4ADE80', dark: '#15803D' },
    warning: { main: '#D97706', light: '#FBBF24', dark: '#B45309' },
    error: { main: '#DC2626', light: '#F87171', dark: '#B91C1C' },
    info: { main: '#0284C7', light: '#38BDF8', dark: '#0369A1' },
    background: { default: '#F5F6FA', paper: '#FFFFFF' },
    text: { primary: '#0F172A', secondary: '#64748B', disabled: '#94A3B8' },
    divider: 'rgba(15, 23, 42, 0.09)',
    action: { hover: 'rgba(15, 23, 42, 0.04)', selected: 'rgba(79, 70, 229, 0.08)' },
  },
};

export const darkScheme: ColorSystemOptions = {
  palette: {
    primary: { main: BRAND.primaryLight, light: '#A5B4FC', dark: BRAND.primary, contrastText: '#0B0D12' },
    secondary: { main: BRAND.secondaryLight, light: '#5EEAD4', dark: BRAND.secondary, contrastText: '#0B0D12' },
    success: { main: '#4ADE80', light: '#86EFAC', dark: '#16A34A' },
    warning: { main: '#FBBF24', light: '#FCD34D', dark: '#D97706' },
    error: { main: '#F87171', light: '#FCA5A5', dark: '#DC2626' },
    info: { main: '#38BDF8', light: '#7DD3FC', dark: '#0284C7' },
    background: { default: '#0B0D12', paper: '#12151C' },
    text: { primary: '#E2E8F0', secondary: '#94A3B8', disabled: '#64748B' },
    divider: 'rgba(148, 163, 184, 0.14)',
    action: { hover: 'rgba(148, 163, 184, 0.08)', selected: 'rgba(129, 140, 248, 0.14)' },
  },
};
