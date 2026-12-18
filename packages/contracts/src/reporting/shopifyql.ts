// ShopifyQL como texto: dividir una consulta en cláusulas, darle el formato de Shopify y cambiar partes
// (periodo, comparación, métricas, dimensiones, filtros, gráfico) sin tocar el resto de lo que escribió el usuario.

/** Orden en que se insertan las cláusulas nuevas. */
export const SHOPIFYQL_CLAUSE_ORDER = [
  'FROM',
  'SHOW',
  'WHERE',
  'GROUP BY',
  'TIMESERIES',
  'WITH',
  'HAVING',
  'SINCE',
  'UNTIL',
  'DURING',
  'COMPARE TO',
  'ORDER BY',
  'LIMIT',
  'VISUALIZE',
] as const;
export type ShopifyqlKeyword = (typeof SHOPIFYQL_CLAUSE_ORDER)[number];
export type ShopifyqlClause = { keyword: ShopifyqlKeyword; body: string };
export type ParsedShopifyql = { /** Texto antes de la primera cláusula (normalmente vacío). */ head: string; clauses: ShopifyqlClause[] };

const KEYWORD_RE = /^(FROM|SHOW|WHERE|GROUP\s+BY|TIMESERIES|WITH|HAVING|SINCE|UNTIL|DURING|COMPARE\s+TO|ORDER\s+BY|LIMIT|VISUALIZE)(?![A-Za-z0-9_])/i;
const WORD = /[A-Za-z0-9_]/;

/** Recorre el texto fuera de comillas y paréntesis: llama a `at(i)` en cada posición de nivel superior. */
function scanTopLevel(text: string, at: (i: number) => number | void): void {
  let depth = 0;
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === "'") quote = false;
      continue;
    }
    if (ch === "'") {
      quote = true;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const skip = at(i);
      if (skip) i += skip - 1;
    }
  }
}

/** Espacios y saltos de línea seguidos → un espacio (dentro de comillas se respeta el texto). */
function squash(text: string): string {
  let out = '';
  let quote = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < text.length) out += text[++i];
      else if (ch === "'") quote = false;
    } else if (ch === "'") {
      quote = true;
      out += ch;
    } else if (/\s/.test(ch)) {
      if (!out.endsWith(' ')) out += ' ';
    } else out += ch;
  }
  return out.trim();
}

export function parseShopifyql(query: string): ParsedShopifyql {
  const starts: { keyword: ShopifyqlKeyword; at: number; bodyAt: number }[] = [];
  scanTopLevel(query, (i) => {
    if (i > 0 && WORD.test(query[i - 1]!)) return;
    const m = KEYWORD_RE.exec(query.slice(i, i + 24));
    if (!m) return;
    starts.push({ keyword: m[1]!.toUpperCase().replace(/\s+/g, ' ') as ShopifyqlKeyword, at: i, bodyAt: i + m[1]!.length });
    return m[1]!.length;
  });
  const clauses: ShopifyqlClause[] = [];
  starts.forEach((s, n) => {
    const body = squash(query.slice(s.bodyAt, starts[n + 1]?.at ?? query.length));
    const prev = clauses.at(-1);
    // COMPARE TO 2026-11-01 UNTIL 2026-11-10: ese UNTIL es de la comparación.
    if (s.keyword === 'UNTIL' && prev?.keyword === 'COMPARE TO') prev.body = `${prev.body} UNTIL ${body}`;
    else clauses.push({ keyword: s.keyword, body });
  });
  return { head: squash(query.slice(0, starts[0]?.at ?? query.length)), clauses };
}

/** Partes separadas por comas (o por AND) fuera de comillas y paréntesis. */
export function splitShopifyqlList(body: string, separator: ',' | 'AND' = ','): string[] {
  const parts: string[] = [];
  let from = 0;
  scanTopLevel(body, (i) => {
    if (separator === ',') {
      if (body[i] !== ',') return;
      parts.push(body.slice(from, i));
      from = i + 1;
      return;
    }
    if ((i > 0 && WORD.test(body[i - 1]!)) || !/^AND(?![A-Za-z0-9_])/i.test(body.slice(i, i + 4))) return;
    parts.push(body.slice(from, i));
    from = i + 3;
    return 3;
  });
  parts.push(body.slice(from));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** El formato de Shopify: una cláusula por línea, sangradas bajo FROM; SINCE … UNTIL y TIMESERIES … WITH juntos. */
export function formatShopifyql(parsed: ParsedShopifyql): string {
  const lines: string[] = parsed.head ? [parsed.head] : [];
  let prev: ShopifyqlKeyword | null = null;
  for (const { keyword, body } of parsed.clauses) {
    const text = body ? `${keyword} ${body}` : keyword;
    if ((keyword === 'UNTIL' && prev === 'SINCE') || (keyword === 'WITH' && (prev === 'TIMESERIES' || prev === 'GROUP BY'))) {
      lines[lines.length - 1] += ` ${text}`;
    } else if (keyword === 'WHERE') {
      const [first, ...rest] = splitShopifyqlList(body, 'AND');
      lines.push(`  WHERE ${first ?? ''}`, ...rest.map((c) => `    AND ${c}`));
    } else lines.push(keyword === 'FROM' || keyword === 'VISUALIZE' ? text : `  ${text}`);
    prev = keyword;
  }
  return lines.join('\n');
}

export const prettyShopifyql = (query: string) => formatShopifyql(parseShopifyql(query));

export function getShopifyqlClause(query: string | ParsedShopifyql, keyword: ShopifyqlKeyword): string | null {
  const parsed = typeof query === 'string' ? parseShopifyql(query) : query;
  return parsed.clauses.find((c) => c.keyword === keyword)?.body ?? null;
}

/** Cambia (string), quita (null) o deja igual (undefined) cada cláusula; las nuevas van en el orden de Shopify. */
export function setShopifyqlClauses(query: string, changes: Partial<Record<ShopifyqlKeyword, string | null>>): string {
  const parsed = parseShopifyql(query);
  let clauses = parsed.clauses;
  for (const [k, value] of Object.entries(changes) as [ShopifyqlKeyword, string | null | undefined][]) {
    if (value === undefined) continue;
    const index = clauses.findIndex((c) => c.keyword === k);
    clauses = clauses.filter((c, i) => c.keyword !== k || (value !== null && i === index));
    if (value === null) continue;
    const kept = clauses.find((c) => c.keyword === k);
    if (kept) {
      kept.body = value;
      continue;
    }
    const order = SHOPIFYQL_CLAUSE_ORDER.indexOf(k);
    const after = clauses.findIndex((c) => SHOPIFYQL_CLAUSE_ORDER.indexOf(c.keyword) > order);
    const clause = { keyword: k, body: value };
    clauses = after < 0 ? [...clauses, clause] : [...clauses.slice(0, after), clause, ...clauses.slice(after)];
  }
  return formatShopifyql({ head: parsed.head, clauses });
}

// ---------- partes ----------

export type ShopifyqlPeriod = { since: string; until: string | null } | { during: string };

export function getShopifyqlPeriod(query: string): ShopifyqlPeriod | null {
  const parsed = parseShopifyql(query);
  const during = getShopifyqlClause(parsed, 'DURING');
  if (during) return { during };
  const since = getShopifyqlClause(parsed, 'SINCE');
  return since ? { since, until: getShopifyqlClause(parsed, 'UNTIL') } : null;
}

export function setShopifyqlPeriod(query: string, period: ShopifyqlPeriod | null): string {
  if (!period) return setShopifyqlClauses(query, { SINCE: null, UNTIL: null, DURING: null });
  if ('during' in period) return setShopifyqlClauses(query, { SINCE: null, UNTIL: null, DURING: period.during });
  return setShopifyqlClauses(query, { DURING: null, SINCE: period.since, UNTIL: period.until });
}

/** "sessions", "total_sales"… (el alias si es "sum(x) AS y"). */
export function shopifyqlItemName(item: string): string {
  return /\s+AS\s+([A-Za-z0-9_]+)$/i.exec(item)?.[1] ?? item.trim();
}

export const getShopifyqlList = (query: string, keyword: 'SHOW' | 'GROUP BY'): string[] => splitShopifyqlList(getShopifyqlClause(query, keyword) ?? '');

export const SHOPIFYQL_VISUALIZATIONS = ['line', 'bar', 'stacked_bar', 'horizontal_bar', 'donut', 'single_metric', 'table'] as const;
export type ShopifyqlVisualization = (typeof SHOPIFYQL_VISUALIZATIONS)[number];
export const SHOPIFYQL_VISUALIZATION_LABELS: Record<ShopifyqlVisualization, string> = {
  line: 'Línea',
  bar: 'Barras',
  stacked_bar: 'Barras apiladas',
  horizontal_bar: 'Barras horizontales',
  donut: 'Dona',
  single_metric: 'Métrica única',
  table: 'Tabla',
};

export type ShopifyqlVisualize = { metrics: string[]; type: string | null; /** Lo que sigue al tipo (ej. ANNOTATE ALL). */ rest: string };

export function getShopifyqlVisualize(query: string): ShopifyqlVisualize | null {
  const body = getShopifyqlClause(query, 'VISUALIZE');
  if (body === null) return null;
  let typeAt = -1;
  scanTopLevel(body, (i) => {
    if (typeAt < 0 && (i === 0 || /\s/.test(body[i - 1]!)) && /^TYPE\s/i.test(body.slice(i, i + 5))) typeAt = i;
  });
  if (typeAt < 0) return { metrics: splitShopifyqlList(body), type: null, rest: '' };
  const m = /^TYPE\s+([A-Za-z_]+)(.*)$/is.exec(body.slice(typeAt))!;
  return { metrics: splitShopifyqlList(body.slice(0, typeAt)), type: m[1]!.toLowerCase(), rest: m[2]!.trim() };
}

export function setShopifyqlVisualize(query: string, v: Pick<ShopifyqlVisualize, 'metrics' | 'type'> | null): string {
  if (!v || !v.metrics.length) return setShopifyqlClauses(query, { VISUALIZE: null });
  const rest = getShopifyqlVisualize(query)?.rest;
  return setShopifyqlClauses(query, { VISUALIZE: `${v.metrics.join(', ')}${v.type ? ` TYPE ${v.type}` : ''}${rest ? ` ${rest}` : ''}` });
}

/** Agrega TOTALS a WITH (para la fila de totales) si la consulta agrupa o es una serie temporal. */
export function withShopifyqlTotals(query: string): string {
  const parsed = parseShopifyql(query);
  if (!getShopifyqlClause(parsed, 'TIMESERIES') && !getShopifyqlClause(parsed, 'GROUP BY')) return formatShopifyql(parsed);
  const flags = splitShopifyqlList(getShopifyqlClause(parsed, 'WITH') ?? '');
  if (flags.some((f) => f.toUpperCase() === 'TOTALS')) return formatShopifyql(parsed);
  return setShopifyqlClauses(query, { WITH: ['TOTALS', ...flags].join(', ') });
}

const CURRENCY_FLAG = /^CURRENCY\s+'([A-Za-z]{3})'$/i;

/** La moneda pedida con WITH CURRENCY 'EUR' (null: la de la tienda). */
export function getShopifyqlCurrency(query: string): string | null {
  const flags = splitShopifyqlList(getShopifyqlClause(query, 'WITH') ?? '');
  const m = flags.map((f) => CURRENCY_FLAG.exec(f)).find(Boolean);
  return m ? m[1]!.toUpperCase() : null;
}

/** Cambia (o quita, con null) la moneda en WITH sin tocar TOTALS ni PERCENT_CHANGE. */
export function setShopifyqlCurrency(query: string, currency: string | null): string {
  const flags = splitShopifyqlList(getShopifyqlClause(query, 'WITH') ?? '').filter((f) => !CURRENCY_FLAG.test(f));
  if (currency) flags.push(`CURRENCY '${currency.toUpperCase()}'`);
  return setShopifyqlClauses(query, { WITH: flags.length ? flags.join(', ') : null });
}

/** Valor para un filtro: número tal cual, texto entre comillas simples. */
export function shopifyqlLiteral(value: string): string {
  return /^-?\d+(\.\d+)?$/.test(value.trim()) ? value.trim() : `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

/** Periodos como los de Shopify ("Últimos 7 días" = desde el inicio del día hace 7 días hasta hoy). */
export const SHOPIFYQL_PERIOD_PRESETS = [
  { key: 'today', label: 'Hoy', since: 'today', until: 'today' },
  { key: 'yesterday', label: 'Ayer', since: 'yesterday', until: 'yesterday' },
  { key: '7d', label: 'Últimos 7 días', since: 'startOfDay(-7d)', until: 'today' },
  { key: '30d', label: 'Últimos 30 días', since: 'startOfDay(-30d)', until: 'today' },
  { key: '90d', label: 'Últimos 90 días', since: 'startOfDay(-90d)', until: 'today' },
  { key: '365d', label: 'Últimos 365 días', since: 'startOfDay(-365d)', until: 'today' },
  { key: 'this_week', label: 'Esta semana', since: 'startOfWeek(0w)', until: 'today' },
  { key: 'last_week', label: 'Semana pasada', since: 'startOfWeek(-1w)', until: 'endOfWeek(-1w)' },
  { key: 'this_month', label: 'Este mes', since: 'startOfMonth(0m)', until: 'today' },
  { key: 'last_month', label: 'Mes pasado', since: 'startOfMonth(-1m)', until: 'endOfMonth(-1m)' },
  { key: 'this_quarter', label: 'Este trimestre', since: 'startOfQuarter(0q)', until: 'today' },
  { key: '12m', label: 'Últimos 12 meses', since: 'startOfMonth(-12m)', until: 'endOfMonth(-1m)' },
  { key: 'this_year', label: 'Este año', since: 'startOfYear(0y)', until: 'today' },
  { key: 'last_year', label: 'Año pasado', since: 'startOfYear(-1y)', until: 'endOfYear(-1y)' },
] as const;

// ---------- columnas del resultado ----------

/**
 * value: dato normal · comparison: periodo de comparación · percent_change: variación (PERCENT_CHANGE)
 * total / comparison_total / percent_change_total: WITH TOTALS · other: auxiliares de Shopify (ej. comparison_until…).
 */
export type ReportColumnRole = 'value' | 'comparison' | 'percent_change' | 'total' | 'comparison_total' | 'percent_change_total' | 'other';

export function classifyReportColumn(name: string): { role: ReportColumnRole; base: string; compareTo: string | null } {
  const rules: [RegExp, ReportColumnRole][] = [
    [/^percent_change_(.+?)__(.+)__totals$/, 'percent_change_total'],
    [/^percent_change_(.+?)__(.+)$/, 'percent_change'],
    [/^comparison_(.+?)__(.+)__totals$/, 'comparison_total'],
    [/^comparison_(.+?)__(.+)$/, 'comparison'],
  ];
  for (const [re, role] of rules) {
    const m = re.exec(name);
    if (m) return { role: m[2]!.endsWith('_to_date') ? 'other' : role, base: m[1]!, compareTo: m[2]! };
  }
  const total = /^(.+?)__totals$/.exec(name);
  return total ? { role: 'total', base: total[1]!, compareTo: null } : { role: 'value', base: name, compareTo: null };
}

/** "periodo anterior", "año anterior" o "comparación" (fechas). */
export function compareToLabel(compareTo: string): string {
  if (compareTo === 'previous_period') return 'periodo anterior';
  if (compareTo.startsWith('previous_year')) return 'año anterior';
  return 'comparación';
}
