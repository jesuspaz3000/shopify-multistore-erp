import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getOrder } from '@/features/orders/api/orders.server';
import OrderDetailView from '@/features/orders/components/OrderDetail';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Pedido' };

type Props = PageProps<'/[tenant]/[shop]/orders/[orderId]'>;

export default function OrderPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <OrderSection params={params} />
    </Suspense>
  );
}

async function OrderSection({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, orderId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'orders:read')) {
    return <Alert severity="info">Tu rol no permite ver los pedidos.</Alert>;
  }
  let order;
  try {
    order = await getOrder(tenant, orderId);
  } catch (error) {
    if (error instanceof ApiError) return <Alert severity="error">{error.message}</Alert>;
    throw error;
  }
  if (!order) notFound();

  return (
    <OrderDetailView
      key={order.id}
      tenant={tenant}
      basePath={`/${tenant}/${shop}`}
      order={order}
      canWrite={can(membership, 'orders:write')}
      canFulfill={can(membership, 'fulfillment:write')}
    />
  );
}
