import type { CollectionCondition, CollectionMatchType, CollectionRelation, CollectionSortOrder } from '@erp/contracts';
import { type SQL, sql } from 'drizzle-orm';

// Condiciones de una colección -> SQL sobre "products" (la tabla debe estar en el FROM con ese nombre).
// Las columnas van escritas a mano: sin JOIN, Drizzle no las califica dentro de las subconsultas.

const GRAMS: Record<string, number> = { GRAMS: 1, KILOGRAMS: 1000, OUNCES: 28.349523125, POUNDS: 453.59237 };
const VARIANT_FIELDS = new Set(['VARIANT_TITLE', 'VARIANT_PRICE', 'VARIANT_COMPARE_AT_PRICE', 'VARIANT_INVENTORY', 'VARIANT_WEIGHT']);

const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => `\\${c}`);
const combine = (parts: SQL[], match: CollectionMatchType) => sql`(${sql.join(parts, match === 'ALL' ? sql` and ` : sql` or `)})`;

/** Lista de ids como un solo parámetro (pueden ser miles). */
export const idArray = (ids: number[]) => sql`${`{${ids.join(',')}}`}::bigint[]`;

/** Comparación de texto sin distinguir mayúsculas (un campo vacío cuenta como texto vacío). */
function textMatches(column: SQL, relation: CollectionRelation, value: string): SQL {
  const text = sql`coalesce(${column}, '')`;
  const v = escapeLike(value);
  switch (relation) {
    case 'EQUALS':
      return sql`lower(${text}) = lower(${value})`;
    case 'NOT_EQUALS':
      return sql`lower(${text}) <> lower(${value})`;
    case 'CONTAINS':
      return sql`${text} ilike ${`%${v}%`}`;
    case 'DOES_NOT_CONTAIN':
      return sql`${text} not ilike ${`%${v}%`}`;
    case 'STARTS_WITH':
      return sql`${text} ilike ${`${v}%`}`;
    case 'ENDS_WITH':
      return sql`${text} ilike ${`%${v}`}`;
    default:
      throw new Error(`Comparación de texto no admitida: ${relation}`);
  }
}

function numberMatches(column: SQL, relation: CollectionRelation, value: SQL): SQL {
  switch (relation) {
    case 'EQUALS':
      return sql`${column} = ${value}`;
    case 'NOT_EQUALS':
      return sql`${column} <> ${value}`;
    case 'GREATER_THAN':
      return sql`${column} > ${value}`;
    case 'LESS_THAN':
      return sql`${column} < ${value}`;
    case 'IS_SET':
      return sql`${column} is not null`;
    case 'IS_NOT_SET':
      return sql`${column} is null`;
    default:
      throw new Error(`Comparación de número no admitida: ${relation}`);
  }
}

function conditionSql(c: CollectionCondition): SQL {
  const each = (fn: (value: string) => SQL) => combine(c.values.map(fn), c.valuesMatch);
  const numeric = sql`${c.values[0] ?? '0'}::numeric`;
  switch (c.field) {
    case 'PRODUCT_TAG':
      return each((v) => {
        const tagged = sql`exists (select 1 from unnest("products"."tags") tag where lower(tag) = lower(${v}))`;
        return c.relation === 'NOT_EQUALS' ? sql`not ${tagged}` : tagged;
      });
    case 'PRODUCT_TITLE':
      return each((v) => textMatches(sql`"products"."title"`, c.relation, v));
    case 'PRODUCT_TYPE':
      return each((v) => textMatches(sql`"products"."product_type"`, c.relation, v));
    case 'PRODUCT_VENDOR':
      return each((v) => textMatches(sql`"products"."vendor"`, c.relation, v));
    case 'PRODUCT_STATUS':
      return each((v) => textMatches(sql`"products"."status"`, c.relation, v));
    case 'PRODUCT_CATEGORY':
      return each((v) => {
        // Las subcategorías llevan delante el código de la categoría: sg-4 -> sg-4-17-2-17.
        const gid = sql`coalesce("products"."category_gid", '')`;
        const inside = c.includeDescendants ? sql`(${gid} = ${v} or ${gid} like ${`${escapeLike(v)}-%`})` : sql`(${gid} = ${v})`;
        return c.relation === 'NOT_EQUALS' ? sql`not ${inside}` : inside;
      });
    case 'VARIANT_TITLE':
      return each((v) => textMatches(sql`pv.title`, c.relation, v));
    case 'VARIANT_PRICE':
      return numberMatches(sql`pv.base_price`, c.relation, numeric);
    case 'VARIANT_COMPARE_AT_PRICE':
      return numberMatches(sql`pv.compare_at_price`, c.relation, numeric);
    case 'VARIANT_INVENTORY':
      return numberMatches(
        sql`(select coalesce(sum(il.available), 0) from inventory_levels il join locations l on l.id = il.location_id
             where il.inventory_item_id = pv.inventory_item_id and l.deleted_at is null)`,
        c.relation,
        numeric,
      );
    case 'VARIANT_WEIGHT': {
      const grams = sql`(coalesce(ii.weight_value, 0) * case ii.weight_unit when 'GRAMS' then 1 when 'OUNCES' then 28.349523125 when 'POUNDS' then 453.59237 else 1000 end)`;
      return numberMatches(grams, c.relation, sql`(${numeric} * ${String(GRAMS[c.unit ?? 'KILOGRAMS'])}::numeric)`);
    }
  }
}

const someVariant = (where: SQL) => sql`exists (
  select 1 from product_variants pv join inventory_items ii on ii.id = pv.inventory_item_id
  where pv.product_id = "products"."id" and pv.deleted_at is null and ${where})`;

/**
 * ¿El producto cumple las condiciones? Las de variante las cumple si ALGUNA de sus variantes las cumple
 * (con "todas", la misma variante debe cumplirlas todas: precio mayor que 200 Y menor que 800).
 * Sin condiciones no entra ninguno.
 */
export function conditionsSql(conditions: CollectionCondition[], match: CollectionMatchType): SQL {
  if (conditions.length === 0) return sql`false`;
  const product = conditions.filter((c) => !VARIANT_FIELDS.has(c.field)).map(conditionSql);
  const variant = conditions.filter((c) => VARIANT_FIELDS.has(c.field)).map(conditionSql);
  return combine([...product, ...(variant.length > 0 ? [someVariant(combine(variant, match))] : [])], match);
}

const minPrice = sql`(select min(pv.base_price) from product_variants pv where pv.product_id = "products"."id" and pv.deleted_at is null)`;

/** Orden de los productos. "Más vendidos" y "más relevantes" los calcula Shopify: aquí, el orden manual. */
export function sortSql(order: CollectionSortOrder | null, position: SQL): SQL[] {
  const id = sql`"products"."id"`;
  switch (order) {
    case 'ALPHA_ASC':
      return [sql`"products"."title"`, id];
    case 'ALPHA_DESC':
      return [sql`"products"."title" desc`, id];
    case 'PRICE_ASC':
      return [sql`${minPrice} nulls last`, id];
    case 'PRICE_DESC':
      return [sql`${minPrice} desc nulls last`, id];
    case 'CREATED':
      return [sql`"products"."created_at"`, id];
    case 'CREATED_DESC':
      return [sql`"products"."created_at" desc`, sql`${id} desc`];
    default:
      return [sql`${position} nulls last`, sql`"products"."title"`, id];
  }
}
