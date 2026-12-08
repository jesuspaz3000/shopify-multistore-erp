import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';

/**
 * Base de datos PROPIA de los tests e2e (DATABASE_URL de vitest.config.e2e.ts, terminada en _test): se crea
 * si no existe y se le aplican las migraciones. Así los tests no dejan datos en la base de desarrollo ni
 * chocan con los procesos en segundo plano de `npm run dev:api` (envíos y sincronización con Shopify).
 */
export default async function setup() {
  const url = new URL(process.env.DATABASE_URL!);
  const name = url.pathname.slice(1);
  if (!name.endsWith('_test')) throw new Error(`Los tests e2e solo corren sobre una base *_test (recibida: ${name})`);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (!rowCount) await client.query(`create database "${name.replaceAll('"', '')}"`);
  } finally {
    await client.end();
  }

  const pool = new pg.Pool({ connectionString: url.toString(), max: 1 });
  try {
    await migrate(drizzle(pool), { migrationsFolder: 'drizzle' });
  } finally {
    await pool.end();
  }
}
