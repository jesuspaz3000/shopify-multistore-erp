import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import CustomerForm from '@/features/customers/components/CustomerForm';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Nuevo cliente' };

type Props = PageProps<'/[tenant]/[shop]/customers/new'>;

export default function NewCustomerPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <NewCustomer params={params} />
    </Suspense>
  );
}

async function NewCustomer({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:write')) {
    return <Alert severity="info">Tu rol no permite crear clientes.</Alert>;
  }
  const shops = await getShopOptions(tenant);
  return <CustomerForm tenant={tenant} listPath={`/${tenant}/${shop}/customers`} canWrite shops={shops} shop={shop === 'all' ? null : shop} />;
}
