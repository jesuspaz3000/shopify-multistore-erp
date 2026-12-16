import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getCollection } from '@/features/collections/api/collections.server';
import CollectionForm from '@/features/collections/components/CollectionForm';
import { getProductFacets } from '@/features/products/api/products.server';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Colección' };

type Props = PageProps<'/[tenant]/[shop]/products/collections/[collectionId]'>;

export default function CollectionPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <CollectionDetail params={params} />
    </Suspense>
  );
}

async function CollectionDetail({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, collectionId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'catalog:read')) {
    return <Alert severity="info">Tu rol no permite ver el catálogo de productos.</Alert>;
  }
  const [collection, facets, shops] = await Promise.all([getCollection(tenant, collectionId), getProductFacets(tenant), getShopOptions(tenant)]);
  if (!collection) notFound();

  return (
    <CollectionForm
      // Otra versión (guardada aquí, por otra persona o en Shopify) = formulario nuevo con esos datos.
      key={`${collection.id}-${collection.version}`}
      tenant={tenant}
      productsPath={`/${tenant}/${shop}/products`}
      collection={collection}
      currency={collection.currency}
      canWrite={can(membership, 'catalog:write')}
      facets={facets}
      shops={shops}
      shop={shop === 'all' ? null : shop}
    />
  );
}
