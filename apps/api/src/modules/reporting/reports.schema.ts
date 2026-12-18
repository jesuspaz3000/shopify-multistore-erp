import { sql } from 'drizzle-orm';
import { boolean, pgTable, primaryKey, text, uniqueIndex, varchar } from 'drizzle-orm/pg-core';
import { fk, id, timestamps, tsz } from '../../shared/database/columns.js';
import { tenants, users } from '../identity/identity.schema.js';

/** Exploraciones: consultas ShopifyQL guardadas por el equipo (aparecen en Informes como "Personalizado"). */
export const reportExplorations = pgTable(
  'report_explorations',
  {
    id: id(),
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: varchar({ length: 120 }).notNull(),
    query: text().notNull(),
    createdByUserId: fk().references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  // El índice único (tenant_id, nombre) también sirve para listar las de una empresa.
  (t) => [uniqueIndex('report_explorations_name_uq').on(t.tenantId, sql`lower(${t.name})`)],
);

/** Por usuario: informes fijados y cuándo abrió cada uno ("Última consulta"). */
export const reportUserStates = pgTable(
  'report_user_states',
  {
    tenantId: fk()
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    userId: fk()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reportKey: varchar({ length: 60 }).notNull(),
    pinned: boolean().notNull().default(false),
    lastViewedAt: tsz(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.userId, t.reportKey] })],
);
