'use client';

import { createTheme } from '@mui/material/styles';
import { components } from './components';
import { darkScheme, lightScheme } from './palette';
import { typography } from './typography';

const theme = createTheme({
  cssVariables: {
    colorSchemeSelector: 'class',
  },
  colorSchemes: {
    light: lightScheme,
    dark: darkScheme,
  },
  shape: { borderRadius: 10 },
  typography,
  components,
});

export default theme;
