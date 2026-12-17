// Lenguaje de consultas de los segmentos de clientes de Shopify (solo la condición WHERE, que es lo que Shopify
// guarda en Segment.query). Referencia: https://shopify.dev/docs/apps/build/shopifyql/segment-query-language-reference
// Lo usan la API (valida y lo convierte a SQL para contar los clientes en el ERP) y la web (colores, descripción).

export const SEGMENT_MAX_CONDITIONS = 10;
export const SEGMENT_QUERY_MAX = 5000;

type AttrType = 'integer' | 'float' | 'date' | 'enum' | 'string' | 'list' | 'function';

export type SegmentAttribute = {
  name: string;
  type: AttrType;
  /** Nombre en el panel de filtros. */
  label: string;
  /** El ERP puede contar los clientes que cumplen el filtro (los demás dependen de pedidos, carritos, etc.). */
  erp: boolean;
  values?: readonly string[];
  /** Ejemplo que se inserta desde la ayuda. */
  example: string;
};

const EMAIL_STATES = ['SUBSCRIBED', 'NOT_SUBSCRIBED', 'PENDING', 'UNSUBSCRIBED', 'REDACTED', 'INVALID'] as const;
const SMS_STATES = ['SUBSCRIBED', 'NOT_SUBSCRIBED', 'PENDING', 'UNSUBSCRIBED', 'REDACTED'] as const;
const ACCOUNT_STATES = ['ENABLED', 'DISABLED', 'INVITED', 'DECLINED'] as const;

const attr = (name: string, type: AttrType, label: string, erp: boolean, example: string, values?: readonly string[]): SegmentAttribute => ({
  name,
  type,
  label,
  erp,
  example,
  ...(values ? { values } : {}),
});

/** Filtros documentados por Shopify. `erp: false` = se guardan y sincronizan, pero el ERP aún no puede contarlos. */
export const SEGMENT_ATTRIBUTES: readonly SegmentAttribute[] = [
  attr('number_of_orders', 'integer', 'Cantidad de pedidos', true, 'number_of_orders >= 1'),
  attr('amount_spent', 'float', 'Importe gastado', true, 'amount_spent > 100'),
  attr('email_subscription_status', 'enum', 'Suscripción por email', true, "email_subscription_status = 'SUBSCRIBED'", EMAIL_STATES),
  attr('sms_subscription_status', 'enum', 'Suscripción por SMS', true, "sms_subscription_status = 'SUBSCRIBED'", SMS_STATES),
  attr('customer_account_status', 'enum', 'Estado de la cuenta', true, "customer_account_status = 'ENABLED'", ACCOUNT_STATES),
  attr('customer_tags', 'list', 'Etiquetas', true, "customer_tags CONTAINS 'VIP'"),
  attr('customer_countries', 'list', 'País (de sus direcciones)', true, "customer_countries CONTAINS 'PE'"),
  attr('customer_regions', 'list', 'Región (de sus direcciones)', true, "customer_regions CONTAINS 'PE-LMA'"),
  attr('customer_email_domain', 'string', 'Dominio del email', true, "customer_email_domain = 'gmail.com'"),
  attr('customer_language', 'string', 'Idioma', true, "customer_language = 'es'"),
  attr('customer_added_date', 'date', 'Fecha de alta', true, 'customer_added_date >= -30d'),
  attr('companies', 'integer', 'Empresa (ID de Shopify)', true, 'companies = 123456789'),
  attr('abandoned_checkout_date', 'date', 'Carrito abandonado', false, 'abandoned_checkout_date >= -30d'),
  attr('first_order_date', 'date', 'Fecha del primer pedido', false, 'first_order_date >= -1y'),
  attr('last_order_date', 'date', 'Fecha del último pedido', false, 'last_order_date >= -90d'),
  attr('products_purchased', 'function', 'Productos comprados', false, 'products_purchased MATCHES (id = 123456789)'),
  attr('orders_placed', 'function', 'Pedidos realizados', false, 'orders_placed MATCHES (count >= 2, date >= -1y)'),
  attr('customer_cities', 'list', 'Ciudad', false, "customer_cities CONTAINS 'PE-LMA-Lima'"),
  attr('predicted_spend_tier', 'enum', 'Gasto previsto', false, "predicted_spend_tier = 'HIGH'"),
  attr('rfm_group', 'enum', 'Grupo RFM', false, "rfm_group = 'CHAMPIONS'"),
  attr('product_subscription_status', 'enum', 'Suscripción a productos', false, "product_subscription_status = 'SUBSCRIBED'"),
  attr('created_by_app_id', 'integer', 'Creado por la app', false, 'created_by_app_id = 123456'),
  attr('store_credit_accounts', 'function', 'Crédito en tienda', false, 'store_credit_accounts MATCHES (balance > 0)'),
  attr('customer_within_distance', 'function', 'Distancia', false, 'customer_within_distance MATCHES (distance <= 10)'),
];

const BY_NAME = new Map(SEGMENT_ATTRIBUTES.map((a) => [a.name, a]));
/** Familias con nombre variable (metacampos, eventos de Shopify Email y de la tienda online). */
const PREFIXED = ['metafields.', 'shopify_email.', 'storefront_event.'];

export function segmentAttribute(name: string): SegmentAttribute | null {
  const known = BY_NAME.get(name);
  if (known) return known;
  if (name === 'anniversary' || PREFIXED.some((p) => name.startsWith(p))) return attr(name, 'function', name, false, name);
  return null;
}

// ---------- léxico ----------

export type SegmentTokenType = 'word' | 'keyword' | 'attribute' | 'number' | 'string' | 'date' | 'operator' | 'paren' | 'comma' | 'unknown';
export type SegmentToken = { type: SegmentTokenType; text: string; start: number; end: number };

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'BETWEEN', 'CONTAINS', 'MATCHES', 'IN']);
const NAMED_DATES = new Set(['today', 'yesterday']);
const OLD_DATES = /^(\d+)_(days|months)_ago$/; // obsoletos (12_months_ago, 30_days_ago...): equivalen a -12m, -30d

/** Separa el texto en piezas (nunca falla: lo que no reconoce queda como 'unknown'). También sirve para colorear. */
export function segmentTokens(text: string): SegmentToken[] {
  const out: SegmentToken[] = [];
  let i = 0;
  const push = (type: SegmentTokenType, end: number) => {
    out.push({ type, text: text.slice(i, end), start: i, end });
    i = end;
  };
  while (i < text.length) {
    const rest = text.slice(i);
    const ws = /^\s+/.exec(rest);
    if (ws) {
      i += ws[0].length;
      continue;
    }
    const c = text[i];
    if (c === "'") {
      let j = i + 1;
      while (j < text.length && text[j] !== "'") j += text[j] === '\\' ? 2 : 1;
      push('string', Math.min(j + 1, text.length));
      continue;
    }
    const date = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?(?![\w-])/.exec(rest);
    if (date) {
      push('date', i + date[0].length);
      continue;
    }
    const old = /^\d+_(days|months)_ago(?!\w)/.exec(rest);
    if (old) {
      push('date', i + old[0].length);
      continue;
    }
    const offset = /^[+-]\d+[dwmy](?![\w.])/.exec(rest);
    if (offset) {
      push('date', i + offset[0].length);
      continue;
    }
    const num = /^-?\d+(\.\d+)?(?![\w.])/.exec(rest);
    if (num) {
      push('number', i + num[0].length);
      continue;
    }
    const word = /^[A-Za-z_][\w.]*/.exec(rest);
    if (word) {
      const w = word[0];
      const type = KEYWORDS.has(w.toUpperCase()) ? 'keyword' : segmentAttribute(w) ? 'attribute' : NAMED_DATES.has(w) || OLD_DATES.test(w) ? 'date' : 'word';
      push(type, i + w.length);
      continue;
    }
    const op = /^(>=|<=|!=|=|>|<)/.exec(rest);
    if (op) {
      push('operator', i + op[0].length);
      continue;
    }
    if (c === '(' || c === ')') push('paren', i + 1);
    else if (c === ',') push('comma', i + 1);
    else push('unknown', i + 1);
  }
  return out;
}

// ---------- árbol ----------

export type SegmentDate =
  | { kind: 'date'; date: string; time: string | null }
  | { kind: 'offset'; amount: number; unit: 'd' | 'w' | 'm' | 'y' }
  | { kind: 'named'; name: 'today' | 'yesterday' };
export type SegmentValue = { kind: 'number'; value: number; raw: string } | { kind: 'string'; value: string } | SegmentDate;

export type SegmentOperator = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'BETWEEN' | 'CONTAINS' | 'NOT CONTAINS' | 'MATCHES' | 'NOT MATCHES';

export type SegmentCondition = {
  type: 'condition';
  attribute: string;
  operator: SegmentOperator;
  values: SegmentValue[];
  /** Texto original de la condición (para describir lo que el ERP no sabe leer). */
  text: string;
  start: number;
  end: number;
};
export type SegmentExpr = SegmentCondition | { type: 'and' | 'or'; items: SegmentExpr[] };

export type SegmentQueryAnalysis =
  | {
      ok: true;
      expr: SegmentExpr;
      conditions: SegmentCondition[];
      /** Filtros que el ERP no puede contar (vacío = el ERP cuenta los clientes). */
      unsupported: string[];
    }
  | { ok: false; error: string; start: number; end: number };

class SegmentSyntaxError extends Error {
  constructor(
    message: string,
    readonly start: number,
    readonly end: number,
  ) {
    super(message);
  }
}

function unquote(raw: string): string {
  return raw.slice(1, -1).replace(/\\(.)/g, '$1');
}

function toDate(t: SegmentToken): SegmentDate | null {
  if (t.type !== 'date' && t.type !== 'string') return null;
  const text = t.type === 'string' ? unquote(t.text) : t.text;
  const abs = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2}))?$/.exec(text);
  if (abs) return Number.isNaN(Date.parse(abs[1])) ? null : { kind: 'date', date: abs[1], time: abs[2] ?? null };
  const off = /^([+-]\d+)([dwmy])$/.exec(text);
  if (off) return { kind: 'offset', amount: Number(off[1]), unit: off[2] as 'd' | 'w' | 'm' | 'y' };
  if (text === 'today' || text === 'yesterday') return { kind: 'named', name: text };
  const old = OLD_DATES.exec(text);
  if (old) return { kind: 'offset', amount: -Number(old[1]), unit: old[2] === 'days' ? 'd' : 'm' };
  return null;
}

class Parser {
  private i = 0;
  readonly conditions: SegmentCondition[] = [];

  constructor(
    private readonly text: string,
    private readonly tokens: SegmentToken[],
  ) {}

  parse(): SegmentExpr {
    const bad = this.tokens.find((t) => t.type === 'unknown');
    if (bad) throw new SegmentSyntaxError(`Carácter no válido: ${bad.text}`, bad.start, bad.end);
    const open = this.tokens.find((t) => t.type === 'string' && (t.text.length < 2 || !t.text.endsWith("'") || t.text.endsWith("\\'")));
    if (open) throw new SegmentSyntaxError('Falta cerrar la comilla del texto', open.start, open.end);
    if (this.tokens.length === 0) throw new SegmentSyntaxError('Escribe una condición (ej. number_of_orders >= 1)', 0, 0);
    const expr = this.or();
    const extra = this.peek();
    if (extra) throw new SegmentSyntaxError(`No se esperaba "${extra.text}"`, extra.start, extra.end);
    return expr;
  }

  private peek(offset = 0): SegmentToken | undefined {
    return this.tokens[this.i + offset];
  }

  private isKeyword(t: SegmentToken | undefined, k: string): boolean {
    return t?.type === 'keyword' && t.text.toUpperCase() === k;
  }

  private fail(message: string): never {
    const t = this.peek();
    const end = this.text.length;
    throw new SegmentSyntaxError(message, t?.start ?? end, t?.end ?? end);
  }

  private or(): SegmentExpr {
    const items = [this.and()];
    while (this.isKeyword(this.peek(), 'OR')) {
      this.i++;
      items.push(this.and());
    }
    return items.length === 1 ? items[0] : { type: 'or', items };
  }

  private and(): SegmentExpr {
    const items = [this.primary()];
    while (this.isKeyword(this.peek(), 'AND')) {
      this.i++;
      items.push(this.primary());
    }
    return items.length === 1 ? items[0] : { type: 'and', items };
  }

  private primary(): SegmentExpr {
    const t = this.peek();
    if (t?.type === 'paren' && t.text === '(') {
      this.i++;
      const inner = this.or();
      const close = this.peek();
      if (close?.type !== 'paren' || close.text !== ')') this.fail('Falta cerrar el paréntesis');
      this.i++;
      return inner;
    }
    return this.condition();
  }

  /** Paréntesis con su contenido tal cual (parámetros de una función: MATCHES (...), anniversary(...)). */
  private group(): void {
    const open = this.peek();
    if (open?.type !== 'paren' || open.text !== '(') this.fail('Se esperaba "("');
    let depth = 0;
    do {
      const t = this.peek();
      if (!t) throw new SegmentSyntaxError('Falta cerrar el paréntesis', open.start, this.text.length);
      if (t.type === 'paren') depth += t.text === '(' ? 1 : -1;
      this.i++;
    } while (depth > 0);
  }

  private value(): SegmentValue {
    const t = this.peek();
    if (!t) this.fail('Falta el valor');
    this.i++;
    if (t.type === 'number') return { kind: 'number', value: Number(t.text), raw: t.text };
    if (t.type === 'string') return { kind: 'string', value: unquote(t.text) };
    if (t.type === 'date') {
      const d = toDate(t);
      if (d) return d;
    }
    if (t.type === 'word' && (t.text === 'true' || t.text === 'false')) return { kind: 'string', value: t.text };
    throw new SegmentSyntaxError(`Valor no válido: ${t.text}`, t.start, t.end);
  }

  private condition(): SegmentCondition {
    const first = this.peek();
    if (!first || (first.type !== 'attribute' && first.type !== 'word')) this.fail(first ? `Se esperaba un filtro y no "${first.text}"` : 'Falta una condición');
    this.i++;
    // Filtro con parámetros: anniversary('metafields.facts.birth_date') = today
    if (this.peek()?.type === 'paren' && this.peek()?.text === '(') this.group();
    const t = this.peek();
    let operator: SegmentOperator;
    const values: SegmentValue[] = [];
    if (t?.type === 'operator') {
      this.i++;
      operator = t.text as SegmentOperator;
      values.push(this.value());
    } else if (this.isKeyword(t, 'BETWEEN')) {
      this.i++;
      operator = 'BETWEEN';
      values.push(this.value());
      if (!this.isKeyword(this.peek(), 'AND')) this.fail('BETWEEN necesita "AND" entre los dos valores');
      this.i++;
      values.push(this.value());
    } else if (this.isKeyword(t, 'CONTAINS') || (this.isKeyword(t, 'NOT') && this.isKeyword(this.peek(1), 'CONTAINS'))) {
      operator = this.isKeyword(t, 'NOT') ? 'NOT CONTAINS' : 'CONTAINS';
      this.i += operator === 'NOT CONTAINS' ? 2 : 1;
      values.push(this.value());
    } else if (this.isKeyword(t, 'MATCHES') || (this.isKeyword(t, 'NOT') && this.isKeyword(this.peek(1), 'MATCHES'))) {
      operator = this.isKeyword(t, 'NOT') ? 'NOT MATCHES' : 'MATCHES';
      this.i += operator === 'NOT MATCHES' ? 2 : 1;
      this.group();
    } else {
      this.fail(t ? `Se esperaba un operador (=, !=, >, >=, <, <=, BETWEEN, CONTAINS) y no "${t.text}"` : 'Falta el operador');
    }
    const end = this.tokens[this.i - 1].end;
    const cond: SegmentCondition = { type: 'condition', attribute: first.text, operator, values, text: this.text.slice(first.start, end), start: first.start, end };
    this.conditions.push(cond);
    return cond;
  }
}

const COMPARISON = ['=', '!=', '>', '>=', '<', '<=', 'BETWEEN'];
const OPERATORS: Record<AttrType, readonly string[]> = {
  integer: COMPARISON,
  float: COMPARISON,
  date: COMPARISON,
  enum: ['=', '!='],
  string: ['=', '!='],
  list: ['CONTAINS', 'NOT CONTAINS'],
  function: ['=', '!=', '>', '>=', '<', '<=', 'BETWEEN', 'MATCHES', 'NOT MATCHES'],
};

/** Revisa que cada filtro exista y que su operador y sus valores sean del tipo correcto. */
function checkCondition(c: SegmentCondition): void {
  const fail = (message: string): never => {
    throw new SegmentSyntaxError(message, c.start, c.end);
  };
  const a = segmentAttribute(c.attribute) ?? fail(`Filtro desconocido: ${c.attribute}`);
  if (!OPERATORS[a.type].includes(c.operator)) fail(`${c.attribute} no admite el operador ${c.operator}`);
  for (const [i, v] of c.values.entries()) {
    if ((a.type === 'integer' || a.type === 'float') && v.kind !== 'number') fail(`${c.attribute} necesita un número`);
    if (a.type === 'integer' && v.kind === 'number' && !Number.isInteger(v.value)) fail(`${c.attribute} necesita un número entero`);
    if (a.type === 'date' && v.kind === 'number') fail(`${c.attribute} necesita una fecha (ej. 2026-01-31, -30d o today)`);
    if (a.type === 'date' && v.kind === 'string') {
      const d = toDate({ type: 'string', text: `'${v.value}'`, start: 0, end: 0 }) ?? fail(`${c.attribute} necesita una fecha (ej. 2026-01-31, -30d o today)`);
      c.values[i] = d; // '2026-01-31' entre comillas también vale
      continue;
    }
    if ((a.type === 'enum' || a.type === 'string' || a.type === 'list') && v.kind !== 'string') fail(`${c.attribute} necesita un texto entre comillas simples`);
    if (a.values && v.kind === 'string' && !a.values.includes(v.value)) fail(`Valor no válido para ${c.attribute}. Usa: ${a.values.join(', ')}`);
  }
}

/** Lee y revisa una condición de segmento. */
export function analyzeSegmentQuery(text: string): SegmentQueryAnalysis {
  try {
    if (text.length > SEGMENT_QUERY_MAX) throw new SegmentSyntaxError(`La consulta supera los ${SEGMENT_QUERY_MAX} caracteres`, 0, text.length);
    const parser = new Parser(text, segmentTokens(text));
    const expr = parser.parse();
    const conditions = parser.conditions;
    if (conditions.length > SEGMENT_MAX_CONDITIONS) {
      const c = conditions[SEGMENT_MAX_CONDITIONS];
      throw new SegmentSyntaxError(`Máximo ${SEGMENT_MAX_CONDITIONS} condiciones por segmento`, c.start, c.end);
    }
    for (const c of conditions) checkCondition(c);
    const unsupported = [...new Set(conditions.filter((c) => !segmentAttribute(c.attribute)!.erp).map((c) => c.attribute))];
    return { ok: true, expr, conditions, unsupported };
  } catch (e) {
    if (e instanceof SegmentSyntaxError) return { ok: false, error: e.message, start: e.start, end: e.end };
    throw e;
  }
}

// ---------- descripción en español ----------

export type SegmentDescribeOptions = { countryName?: (code: string) => string; languageName?: (code: string) => string };

const STATE_LABELS: Record<string, string> = {
  SUBSCRIBED: 'suscrito',
  NOT_SUBSCRIBED: 'no suscrito',
  PENDING: 'pendiente de confirmar',
  UNSUBSCRIBED: 'dado de baja',
  REDACTED: 'eliminado',
  INVALID: 'inválido',
};
const ACCOUNT_LABELS: Record<string, string> = { ENABLED: 'activa', DISABLED: 'sin crear', INVITED: 'invitada', DECLINED: 'rechazada' };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function dateNoun(v: SegmentValue): string {
  if (v.kind === 'named') return v.name === 'today' ? 'hoy' : 'ayer';
  if (v.kind === 'offset') {
    const n = Math.abs(v.amount);
    const unit = { d: ['día', 'días'], w: ['semana', 'semanas'], m: ['mes', 'meses'], y: ['año', 'años'] }[v.unit];
    return `${v.amount <= 0 ? 'hace' : 'dentro de'} ${plural(n, unit[0], unit[1])}`;
  }
  if (v.kind === 'date') {
    const [y, m, d] = v.date.split('-');
    return `el ${d}/${m}/${y}${v.time ? ` a las ${v.time.slice(0, 5)}` : ''}`;
  }
  return String(v.kind === 'number' ? v.raw : v.value);
}

const contract = (s: string) => s.replace(/\bde el\b/g, 'del');

function dateClause(c: SegmentCondition): string {
  const [a, b] = c.values.map(dateNoun);
  switch (c.operator) {
    case '=':
      return a;
    case '!=':
      return contract(`en un día distinto de ${a}`);
    case '>':
      return contract(`después de ${a}`);
    case '>=':
      return `desde ${a}`;
    case '<':
      return contract(`antes de ${a}`);
    case '<=':
      return `hasta ${a}`;
    case 'BETWEEN':
      return `entre ${a} y ${b}`;
    default:
      return c.text;
  }
}

function amountClause(c: SegmentCondition, unit: (n: number) => string): string {
  const [a, b] = c.values.map((v) => (v.kind === 'number' ? v.value : 0));
  switch (c.operator) {
    case '=':
      return `exactamente ${unit(a)}`;
    case '!=':
      return `una cantidad distinta de ${unit(a)}`;
    case '>':
      return `más de ${unit(a)}`;
    case '>=':
      return `al menos ${unit(a)}`;
    case '<':
      return `menos de ${unit(a)}`;
    case '<=':
      return `como máximo ${unit(a)}`;
    case 'BETWEEN':
      return `entre ${a} y ${unit(b)}`;
    default:
      return c.text;
  }
}

function describeCondition(c: SegmentCondition, o: SegmentDescribeOptions): string {
  const s = c.values[0]?.kind === 'string' ? c.values[0].value : '';
  const not = c.operator === '!=' || c.operator === 'NOT CONTAINS';
  switch (c.attribute) {
    case 'number_of_orders': {
      const n = c.values[0]?.kind === 'number' ? c.values[0].value : -1;
      if ((c.operator === '=' && n === 0) || (c.operator === '<' && n === 1) || (c.operator === '<=' && n === 0)) return 'no han realizado pedidos';
      return `han realizado ${amountClause(c, (k) => plural(k, 'pedido', 'pedidos'))}`;
    }
    case 'amount_spent':
      return `han gastado ${amountClause(c, (k) => String(k))}`;
    case 'email_subscription_status':
    case 'sms_subscription_status': {
      const channel = c.attribute.startsWith('email') ? 'email marketing' : 'SMS marketing';
      if (s === 'SUBSCRIBED') return `${not ? 'no ' : ''}están suscritos a ${channel}`;
      return `${not ? 'no ' : ''}tienen ${channel} «${STATE_LABELS[s] ?? s}»`;
    }
    case 'customer_account_status':
      return `${not ? 'no ' : ''}tienen la cuenta «${ACCOUNT_LABELS[s] ?? s}»`;
    case 'customer_tags':
      return `${not ? 'no ' : ''}tienen la etiqueta «${s}»`;
    case 'customer_countries':
      return `${not ? 'no ' : ''}tienen una dirección en ${o.countryName?.(s) ?? s}`;
    case 'customer_regions':
      return `${not ? 'no ' : ''}tienen una dirección en la región ${s}`;
    case 'customer_cities':
      return `${not ? 'no ' : ''}tienen una dirección en la ciudad ${s}`;
    case 'customer_email_domain':
      return `${not ? 'no ' : ''}tienen un email de ${s}`;
    case 'customer_language':
      return `${not ? 'no ' : ''}usan el idioma ${o.languageName?.(s) ?? s}`;
    case 'customer_added_date':
      return `se registraron ${dateClause(c)}`;
    case 'abandoned_checkout_date':
      return `abandonaron un carrito ${dateClause(c)}`;
    case 'first_order_date':
      return `hicieron su primer pedido ${dateClause(c)}`;
    case 'last_order_date':
      return `hicieron su último pedido ${dateClause(c)}`;
    case 'companies':
      return `${not ? 'no ' : ''}son contacto de la empresa ${c.values[0]?.kind === 'number' ? c.values[0].raw : ''}`;
    default:
      return `cumplen ${c.text}`;
  }
}

function describeExpr(e: SegmentExpr, o: SegmentDescribeOptions, nested: boolean): string {
  if (e.type === 'condition') return describeCondition(e, o);
  const parts = e.items.map((i) => describeExpr(i, o, true));
  const joined = e.type === 'or' ? parts.join(' o ') : parts.length > 1 ? `${parts.slice(0, -1).join(', ')} y ${parts.at(-1)}` : parts[0];
  return nested ? `(${joined})` : joined;
}

/** "Clientes que han realizado al menos 1 pedido." (null si la consulta no es válida). */
export function describeSegmentQuery(text: string, options: SegmentDescribeOptions = {}): string | null {
  const a = analyzeSegmentQuery(text);
  return a.ok ? `Clientes que ${describeExpr(a.expr, options, false)}.` : null;
}
