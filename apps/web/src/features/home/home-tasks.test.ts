import type { HomeOverview } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { homeTasks, setupSteps } from './home-tasks';

const base: HomeOverview = {
  shops: { total: 1, connected: 1, missingScopes: [] },
  products: { total: 10, active: 9, outOfStock: 0 },
  customers: { total: 3 },
  locations: { total: 1 },
  orders: { toFulfill: 0, unpaid: 0, openDrafts: 0, failed: [] },
  sync: { failed: 0, retrying: 0 },
};

describe('pendientes del inicio', () => {
  it('sin nada pendiente no hay tareas', () => {
    expect(homeTasks(base, '/e/all', '/e/settings/shops')).toEqual([]);
  });

  it('ordena por urgencia y enlaza a la lista filtrada', () => {
    const tasks = homeTasks(
      {
        ...base,
        products: { total: 10, active: 9, outOfStock: 2 },
        orders: { toFulfill: 1, unpaid: 3, openDrafts: 10, failed: [] },
        sync: { failed: 1, retrying: 2 },
        shops: { total: 1, connected: 1, missingScopes: [{ id: 4, name: 'Lima', scopes: ['read_reports'] }] },
      },
      '/e/all',
      '/e/settings/shops',
    );
    expect(tasks.map((t) => [t.label, t.href])).toEqual([
      ['1 cambio no llegó a Shopify', '/e/all/sync'],
      ['1 pedido por preparar', '/e/all/orders?tab=unfulfilled'],
      ['3 pedidos con el pago pendiente', '/e/all/orders?tab=unpaid'],
      ['10 borradores abiertos', '/e/all/orders/drafts?tab=open'],
      ['2 productos agotados', '/e/all/products?stock=out'],
      ['2 cambios se reintentan solo', '/e/all/sync'],
      ['Lima: a la app de Shopify le faltan permisos (read_reports)', '/e/settings/shops'],
    ]);
  });

  it('muchos permisos faltantes se resumen', () => {
    const scopes = ['read_orders', 'read_products', 'read_customers', 'read_reports'];
    const [task] = homeTasks({ ...base, shops: { total: 1, connected: 1, missingScopes: [{ id: 4, name: 'Lima', scopes }] } }, '/e/all', '/s');
    expect(task!.label).toBe('Lima: a la app de Shopify le faltan 4 permisos');
  });

  it('lo que el rol no ve (null) no genera tareas', () => {
    expect(homeTasks({ ...base, orders: null, sync: null, products: null }, '/e/all', '/s')).toEqual([]);
  });
});

describe('primeros pasos', () => {
  it('marca lo hecho', () => {
    const none = setupSteps({ ...base, shops: { total: 0, connected: 0, missingScopes: [] }, products: { total: 0, active: 0, outOfStock: 0 } }, '/e/all', '/s');
    expect(none.map((s) => s.done)).toEqual([false, false, false]);
    expect(none[2]!.href).toBe('/e/all/products/new');
    expect(setupSteps(base, '/e/all', '/s').every((s) => s.done)).toBe(true);
  });
});
