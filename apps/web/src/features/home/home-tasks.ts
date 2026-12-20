import type { HomeOverview } from '@erp/contracts';

export type HomeTask = { key: string; label: string; href: string; tone: 'warning' | 'error' | 'info' };

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es')} ${n === 1 ? one : many}`;

/** Lo que hay que atender, en orden de urgencia. `shopPath` = /{empresa}/{tienda}. */
export function homeTasks(data: HomeOverview, shopPath: string, settingsPath: string): HomeTask[] {
  const tasks: HomeTask[] = [];
  const { orders, sync, products, shops } = data;
  if (sync && sync.failed > 0) {
    tasks.push({ key: 'sync', tone: 'error', href: `${shopPath}/sync`, label: `${plural(sync.failed, 'cambio no llegó', 'cambios no llegaron')} a Shopify` });
  }
  if (orders && orders.toFulfill > 0) {
    tasks.push({ key: 'fulfill', tone: 'warning', href: `${shopPath}/orders?tab=unfulfilled`, label: `${plural(orders.toFulfill, 'pedido', 'pedidos')} por preparar` });
  }
  if (orders && orders.unpaid > 0) {
    tasks.push({ key: 'unpaid', tone: 'warning', href: `${shopPath}/orders?tab=unpaid`, label: `${plural(orders.unpaid, 'pedido', 'pedidos')} con el pago pendiente` });
  }
  if (orders?.openDrafts) {
    tasks.push({ key: 'drafts', tone: 'info', href: `${shopPath}/orders/drafts?tab=open`, label: `${plural(orders.openDrafts, 'borrador abierto', 'borradores abiertos')}` });
  }
  if (products && products.outOfStock > 0) {
    tasks.push({ key: 'stock', tone: 'warning', href: `${shopPath}/products?stock=out`, label: `${plural(products.outOfStock, 'producto agotado', 'productos agotados')}` });
  }
  if (sync && sync.retrying > 0) {
    tasks.push({ key: 'retrying', tone: 'info', href: `${shopPath}/sync`, label: `${plural(sync.retrying, 'cambio se reintenta', 'cambios se reintentan')} solo` });
  }
  for (const s of shops.missingScopes) {
    tasks.push({ key: `scopes-${s.id}`, tone: 'warning', href: settingsPath, label: `${s.name}: a la app de Shopify le faltan ${s.scopes.length <= 3 ? `permisos (${s.scopes.join(', ')})` : `${s.scopes.length} permisos`}` });
  }
  return tasks;
}

export type SetupStep = { key: string; label: string; help: string; done: boolean; href: string };

/** Primeros pasos: se muestran mientras falte alguno. */
export function setupSteps(data: HomeOverview, shopPath: string, settingsPath: string): SetupStep[] {
  return [
    { key: 'shop', label: 'Agrega tu tienda', help: 'Crea la tienda en el ERP con su moneda y zona horaria.', done: data.shops.total > 0, href: settingsPath },
    { key: 'connect', label: 'Conéctala con Shopify', help: 'Con la app de Shopify Dev: el ERP lee y guarda los datos en tu tienda.', done: data.shops.connected > 0, href: settingsPath },
    {
      key: 'import',
      label: 'Trae tu catálogo',
      help: 'Importa productos, bodegas, stock y clientes desde Shopify (o crea tu primer producto).',
      done: !data.products || data.products.total > 0,
      href: data.shops.connected > 0 ? settingsPath : `${shopPath}/products/new`,
    },
  ];
}
