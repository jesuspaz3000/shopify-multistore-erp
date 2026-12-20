// Punto de entrada de @erp/contracts: esquemas Zod y tipos compartidos API <-> Web.
import { z } from 'zod';

// Mensajes de validación por defecto en español (API y frontend comparten esta configuración).
z.config(z.locales.es());

export * from './catalog/index.js';
export * from './common/index.js';
export * from './customers/index.js';
export * from './home/index.js';
export * from './identity/index.js';
export * from './inventory/index.js';
export * from './locations/index.js';
export * from './marketing/index.js';
export * from './members/index.js';
export * from './orders/index.js';
export * from './roles/index.js';
export * from './shops/index.js';
export * from './sync/index.js';
export * from './reporting/index.js';
