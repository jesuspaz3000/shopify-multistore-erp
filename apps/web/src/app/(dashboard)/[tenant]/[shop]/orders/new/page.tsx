import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import OrderCreate from '@/features/orders/components/OrderCreate';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Crear pedido' };

type Props = PageProps<'/[tenant]/[shop]/orders/new'>;

export default function NewOrderPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <NewOrder params={params} />
    </Suspense>
  );
}

async function NewOrder({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'orders:write')) {
    return <Alert severity="info">Tu rol no permite crear pedidos.</Alert>;
  }
  const shops = (await getShopOptions(tenant)).filter((s) => s.connected && (shop === 'all' || s.handle === shop));
  if (!shops.length) {
    return <Alert severity="info">Conecta una tienda de Shopify para crear pedidos.</Alert>;
  }

  return <OrderCreate tenant={tenant} listPath={`/${tenant}/${shop}/orders`} shops={shops.map((s) => ({ id: s.id, name: s.name, currency: s.currencyCode }))} />;
}
