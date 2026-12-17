import { analyzeSegmentQuery, describeSegmentQuery, segmentTokens } from '@erp/contracts';
import { describe, expect, it } from 'vitest';

const ok = (q: string) => {
  const a = analyzeSegmentQuery(q);
  if (!a.ok) throw new Error(a.error);
  return a;
};
const error = (q: string) => {
  const a = analyzeSegmentQuery(q);
  if (a.ok) throw new Error('debía fallar');
  return a;
};

describe('analyzeSegmentQuery', () => {
  it('lee los segmentos por defecto de Shopify', () => {
    expect(ok('number_of_orders >= 1').expr).toMatchObject({ attribute: 'number_of_orders', operator: '>=', values: [{ kind: 'number', value: 1 }] });
    expect(ok("email_subscription_status = 'SUBSCRIBED'").unsupported).toEqual([]);
    expect(ok('abandoned_checkout_date >= -30d').unsupported).toEqual(['abandoned_checkout_date']);
  });

  it('AND va antes que OR, y los paréntesis agrupan', () => {
    const e = ok("customer_tags CONTAINS 'vip' OR amount_spent > 100 AND number_of_orders BETWEEN 2 AND 5").expr;
    expect(e).toMatchObject({ type: 'or', items: [{ attribute: 'customer_tags' }, { type: 'and', items: [{ attribute: 'amount_spent' }, { operator: 'BETWEEN' }] }] });
    const g = ok("email_subscription_status = 'SUBSCRIBED' AND (customer_countries CONTAINS 'CA' OR amount_spent > 999.99)").expr;
    expect(g).toMatchObject({ type: 'and', items: [{ attribute: 'email_subscription_status' }, { type: 'or' }] });
  });

  it('fechas: absolutas, con hora, relativas, today/yesterday y entre comillas', () => {
    expect(ok('customer_added_date BETWEEN 2026-01-01 AND today').conditions[0].values).toEqual([
      { kind: 'date', date: '2026-01-01', time: null },
      { kind: 'named', name: 'today' },
    ]);
    expect(ok('last_order_date > 2026-05-30T16:00:00').conditions[0].values[0]).toEqual({ kind: 'date', date: '2026-05-30', time: '16:00:00' });
    expect(ok('customer_added_date >= -2w').conditions[0].values[0]).toEqual({ kind: 'offset', amount: -2, unit: 'w' });
    expect(ok("customer_added_date >= '2026-02-01'").conditions[0].values[0]).toMatchObject({ kind: 'date', date: '2026-02-01' });
    expect(ok('customer_added_date >= 30_days_ago').conditions[0].values[0]).toEqual({ kind: 'offset', amount: -30, unit: 'd' });
  });

  it('acepta funciones de Shopify aunque el ERP no las cuente', () => {
    const a = ok("products_purchased MATCHES (tag = 'Sports wear', date > -3m) AND number_of_orders > 0");
    expect(a.unsupported).toEqual(['products_purchased']);
    expect(ok("anniversary('metafields.facts.birth_date') = today").unsupported).toEqual(['anniversary']);
  });

  it('explica los errores en español y dónde están', () => {
    expect(error('number_of_orders >= ').error).toBe('Falta el valor');
    expect(error('numero_de_pedidos > 1')).toMatchObject({ error: 'Filtro desconocido: numero_de_pedidos', start: 0 });
    expect(error("email_subscription_status = 'SI'").error).toMatch(/^Valor no válido para email_subscription_status/);
    expect(error('customer_tags = 1').error).toBe('customer_tags no admite el operador =');
    expect(error('number_of_orders > 1.5').error).toBe('number_of_orders necesita un número entero');
    expect(error("customer_tags CONTAINS 'vip").error).toBe('Falta cerrar la comilla del texto');
    expect(error('(number_of_orders > 1').error).toBe('Falta cerrar el paréntesis');
    expect(error(Array.from({ length: 11 }, () => 'number_of_orders > 1').join(' AND ')).error).toBe('Máximo 10 condiciones por segmento');
  });
});

describe('describeSegmentQuery', () => {
  it('describe como Shopify', () => {
    expect(describeSegmentQuery('number_of_orders >= 1')).toBe('Clientes que han realizado al menos 1 pedido.');
    expect(describeSegmentQuery('number_of_orders = 0')).toBe('Clientes que no han realizado pedidos.');
    expect(describeSegmentQuery("email_subscription_status = 'SUBSCRIBED'")).toBe('Clientes que están suscritos a email marketing.');
    expect(describeSegmentQuery("customer_tags CONTAINS 'vip' AND customer_countries CONTAINS 'PE'", { countryName: () => 'Perú' })).toBe(
      'Clientes que tienen la etiqueta «vip» y tienen una dirección en Perú.',
    );
    expect(describeSegmentQuery('customer_added_date > 2026-01-31 OR abandoned_checkout_date >= -30d')).toBe(
      'Clientes que se registraron después del 31/01/2026 o abandonaron un carrito desde hace 30 días.',
    );
  });
});

describe('segmentTokens', () => {
  it('colorea sin fallar aunque el texto esté a medias', () => {
    expect(segmentTokens("number_of_orders >= 1 AND customer_tags CONTAINS 'v").map((t) => t.type)).toEqual([
      'attribute',
      'operator',
      'number',
      'keyword',
      'attribute',
      'keyword',
      'string',
    ]);
  });
});
