import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import CollectionForm from '@/features/collections/components/CollectionForm';
import { getProductFacets } from '@/features/products/api/products.server';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Nueva colección' };

type Props = PageProps<'/[tenant]/[shop]/products/collections/new'>;

export default function NewCollectionPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <NewCollection params={params} />
    </Suspense>
  );
}

async function NewCollection({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'catalog:write')) {
    return <Alert severity="info">Tu rol no permite crear colecciones.</Alert>;
  }
  const [facets, shops] = await Promise.all([getProductFacets(tenant), getShopOptions(tenant)]);

  return (
    <CollectionForm
      tenant={tenant}
      productsPath={`/${tenant}/${shop}/products`}
      currency={membership.reportingCurrency}
      canWrite
      facets={facets}
      shops={shops}
      shop={shop === 'all' ? null : shop}
    />
  );
}
