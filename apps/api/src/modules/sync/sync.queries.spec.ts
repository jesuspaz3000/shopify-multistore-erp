import { describe, expect, it } from 'vitest';
import { toIssue, toQueueSummary } from './sync.queries.js';

const shops = new Map([[3, { id: 3, handle: 'lima', name: 'Tienda Lima' }]]);
const row = {
  kind: 'product',
  id: '9',
  shop_id: '3',
  status: 'pending',
  attempts: 2,
  last_error: 'Shopify: Título vacío',
  next_attempt_at: '2026-12-19T10:00:00Z',
  updated_at: '2026-12-19T09:59:00Z',
  entity_id: '41',
  label: 'Polera',
  detail: null,
  deleted: false,
};

describe('toIssue', () => {
  it('un envío en cola con error se reintenta solo y muestra cuándo', () => {
    expect(toIssue(row, shops)).toEqual({
      kind: 'product',
      id: 9,
      shop: { id: 3, handle: 'lima', name: 'Tienda Lima' },
      entity: { id: 41, label: 'Polera', detail: null, deleted: false },
      status: 'retrying',
      message: 'Shopify: Título vacío',
      attempts: 2,
      nextAttemptAt: '2026-12-19T10:00:00.000Z',
      updatedAt: '2026-12-19T09:59:00.000Z',
    });
  });

  it('con error ya no tiene próximo reintento; sin entidad ni tienda visible no falla', () => {
    const issue = toIssue({ ...row, status: 'error', shop_id: 8, entity_id: null, deleted: true, last_error: null }, shops);
    expect(issue).toMatchObject({ status: 'failed', nextAttemptAt: null, message: 'Error desconocido', shop: { id: 8, name: 'Tienda #8' }, entity: { id: null, deleted: true } });
  });
});

describe('toQueueSummary', () => {
  it('convierte los conteos de Postgres (texto) y deja ceros si la cola está vacía', () => {
    expect(toQueueSummary('stock', { pending: '2', retrying: '1', failed: '0', sent: '5', last_sent_at: '2026-12-19T09:00:00Z' })).toEqual({
      kind: 'stock',
      pending: 2,
      retrying: 1,
      failed: 0,
      sentLast24h: 5,
      lastSentAt: '2026-12-19T09:00:00.000Z',
    });
    expect(toQueueSummary('segment', undefined)).toMatchObject({ pending: 0, failed: 0, lastSentAt: null });
  });
});
