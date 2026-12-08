import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';

// Misma conexión que en desarrollo (.env de la raíz) pero otra base: <nombre>_test (ver test/global-setup.ts).
try {
  process.loadEnvFile('../../.env');
} catch {
  // En CI la variable viene del entorno.
}
const testDatabaseUrl = (() => {
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://localhost/shopify_erp');
  if (!url.pathname.endsWith('_test')) url.pathname = `${url.pathname}_test`;
  return url.toString();
})();
// También para test/global-setup.ts (corre en este proceso, sin el `env` de los tests).
process.env.DATABASE_URL = testDatabaseUrl;

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.e2e-spec.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // Se definen antes de importar AppModule (ConfigModule lee el entorno al importarse).
    // Tienen prioridad sobre el .env: los tests ejercitan el registro aunque en local esté desactivado.
    // Las imágenes subidas en los tests van a una carpeta temporal (no a storage/ del proyecto).
    env: {
      DATABASE_URL: testDatabaseUrl,
      ALLOW_SIGNUP: 'true',
      MEDIA_STORAGE_ROOT: join(tmpdir(), 'erp-e2e-media'),
      // Llave fija SOLO para tests (32 bytes en base64); Shopify se simula con fetch.
      TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
      // Los envíos a Shopify y la sincronización periódica no corren solos en los tests: cada test lo dispara cuando quiere.
      SHOPIFY_STOCK_PUSH_INTERVAL_MS: '0',
      SHOPIFY_POLL_INTERVAL_MS: '0',
    },
  },
});
