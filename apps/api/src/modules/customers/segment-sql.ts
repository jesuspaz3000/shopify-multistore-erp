import type { SegmentCondition, SegmentExpr, SegmentValue } from '@erp/contracts';
import { and, or, type SQL, sql } from 'drizzle-orm';
import { customers } from './customers.schema.js';

/** La condición usa un filtro que el ERP no puede evaluar (pedidos, carritos...): la cuenta solo Shopify. */
export class SegmentNotEvaluable extends Error {}

const num = (v: SegmentValue | undefined) => (v?.kind === 'number' ? v.raw : '0');
const str = (v: SegmentValue | undefined) => (v?.kind === 'string' ? v.value : '');

function compare(left: SQL, op: string, values: SQL[]): SQL {
  switch (op) {
    case '=':
      return sql`${left} = ${values[0]}`;
    case '!=':
      return sql`${left} <> ${values[0]}`;
    case '>':
      return sql`${left} > ${values[0]}`;
    case '>=':
      return sql`${left} >= ${values[0]}`;
    case '<':
      return sql`${left} < ${values[0]}`;
    case '<=':
      return sql`${left} <= ${values[0]}`;
    case 'BETWEEN':
      return sql`${left} between ${values[0]} and ${values[1]}`;
    default:
      throw new SegmentNotEvaluable(`Operador no soportado: ${op}`);
  }
}

/** Día (en la zona horaria de la tienda) que representa el valor: 2026-01-31, -30d, today... */
function dayOf(v: SegmentValue, tz: string): SQL {
  const today = sql`(now() at time zone ${tz})::date`;
  if (v.kind === 'date') return sql`${v.date}::date`;
  if (v.kind === 'named') return v.name === 'today' ? today : sql`(${today} - 1)`;
  if (v.kind === 'offset') {
    const unit = { d: 'days', w: 'weeks', m: 'months', y: 'years' }[v.unit];
    return sql`(${today} + make_interval(${sql.raw(unit)} => ${v.amount}))::date`;
  }
  throw new SegmentNotEvaluable('Fecha no válida');
}

/** Fechas: por días completos en la zona horaria de la tienda; con hora (2026-05-30T16:00:00), al segundo. */
function dateCondition(column: SQL, c: SegmentCondition, tz: string): SQL {
  const withTime = c.values.some((v) => v.kind === 'date' && v.time);
  if (withTime) {
    const at = (v: SegmentValue) => (v.kind === 'date' ? sql`${`${v.date} ${v.time ?? '00:00:00'}`}::timestamp` : sql`${dayOf(v, tz)}::timestamp`);
    return compare(sql`(${column} at time zone ${tz})`, c.operator, c.values.map(at));
  }
  return compare(
    sql`(${column} at time zone ${tz})::date`,
    c.operator,
    c.values.map((v) => dayOf(v, tz)),
  );
}

function listCondition(exists: SQL, c: SegmentCondition): SQL {
  return c.operator === 'NOT CONTAINS' ? sql`not ${exists}` : exists;
}

function condition(c: SegmentCondition, tz: string): SQL {
  const values = c.values.map((v) => sql`${v.kind === 'number' ? v.raw : str(v)}`);
  const v = str(c.values[0]);
  switch (c.attribute) {
    case 'number_of_orders':
      return compare(
        sql`${customers.numberOfOrders}`,
        c.operator,
        c.values.map((x) => sql`${Number(num(x))}`),
      );
    case 'amount_spent':
      return compare(
        sql`${customers.amountSpent}`,
        c.operator,
        c.values.map((x) => sql`${num(x)}::numeric`),
      );
    case 'email_subscription_status':
      return compare(
        sql`coalesce((select sc.marketing_state from customer_email_marketing_consent sc where sc.customer_id = ${customers.id}), 'NOT_SUBSCRIBED')`,
        c.operator,
        values,
      );
    case 'sms_subscription_status':
      return compare(
        sql`coalesce((select sc.marketing_state from customer_sms_marketing_consent sc where sc.customer_id = ${customers.id}), 'NOT_SUBSCRIBED')`,
        c.operator,
        values,
      );
    case 'customer_account_status':
      return compare(sql`${customers.state}`, c.operator, values);
    case 'customer_tags':
      // Las etiquetas de Shopify no distinguen mayúsculas.
      return listCondition(sql`exists (select 1 from unnest(${customers.tags}) st where lower(st) = lower(${v}))`, c);
    case 'customer_countries':
      return listCondition(sql`exists (select 1 from customer_addresses sa where sa.customer_id = ${customers.id} and upper(sa.country_code) = upper(${v}))`, c);
    case 'customer_regions':
      // 'PE-LMA' (país-región) o solo el código de la región.
      return listCondition(
        sql`exists (select 1 from customer_addresses sa where sa.customer_id = ${customers.id} and sa.province_code is not null
          and (upper(sa.province_code) = upper(${v}) or upper(sa.country_code || '-' || sa.province_code) = upper(${v})))`,
        c,
      );
    case 'customer_email_domain':
      return compare(sql`lower(split_part(${customers.email}, '@', 2))`, c.operator, [sql`lower(${v})`]);
    case 'customer_language': {
      // 'es' incluye 'es-PE'.
      const same = sql`(lower(${customers.locale}) = lower(${v}) or lower(${customers.locale}) like lower(${v}) || '-%')`;
      return c.operator === '=' ? same : sql`not coalesce(${same}, false)`;
    }
    case 'customer_added_date':
      return dateCondition(sql`${customers.createdAt}`, c, tz);
    case 'companies': {
      if (c.operator !== '=' && c.operator !== '!=') throw new SegmentNotEvaluable('companies solo admite = o !=');
      const exists = sql`exists (select 1 from company_contacts cc join companies co on co.id = cc.company_id
        where cc.customer_id = ${customers.id} and cc.deleted_at is null and co.deleted_at is null and co.shopify_gid = ${`gid://shopify/Company/${num(c.values[0])}`})`;
      return c.operator === '=' ? exists : sql`not ${exists}`;
    }
    default:
      throw new SegmentNotEvaluable(c.attribute);
  }
}

/** Condición del segmento como SQL sobre la tabla customers (lanza SegmentNotEvaluable si usa filtros solo de Shopify). */
export function segmentWhere(expr: SegmentExpr, tz: string): SQL {
  if (expr.type === 'condition') return condition(expr, tz);
  const parts = expr.items.map((e) => segmentWhere(e, tz));
  return (expr.type === 'and' ? and(...parts) : or(...parts)) ?? sql`true`;
}

