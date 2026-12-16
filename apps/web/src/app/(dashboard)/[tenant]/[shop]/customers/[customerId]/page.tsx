import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getCustomer } from '@/features/customers/api/customers.server';
import CustomerForm from '@/features/customers/components/CustomerForm';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Cliente' };

type Props = PageProps<'/[tenant]/[shop]/customers/[customerId]'>;

export default function CustomerPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <CustomerDetail params={params} />
    </Suspense>
  );
}

async function CustomerDetail({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, customerId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }
  const [customer, shops] = await Promise.all([getCustomer(tenant, customerId), getShopOptions(tenant)]);
  if (!customer) notFound();

  return (
    <CustomerForm
      // Otra versión (guardada aquí, por otra persona o en Shopify) = formulario nuevo con esos datos.
      key={`${customer.id}-${customer.version}`}
      tenant={tenant}
      listPath={`/${tenant}/${shop}/customers`}
      customer={customer}
      canWrite={can(membership, 'customers:write')}
      shops={shops}
      shop={shop === 'all' ? null : shop}
    />
  );
}
