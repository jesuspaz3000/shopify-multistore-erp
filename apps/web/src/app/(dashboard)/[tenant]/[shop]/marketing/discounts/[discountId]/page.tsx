import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getDiscount } from '@/features/discounts/api/discounts.server';
import DiscountForm from '@/features/discounts/components/DiscountForm';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Descuento' };

type Props = PageProps<'/[tenant]/[shop]/marketing/discounts/[discountId]'>;

export default function DiscountPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <DiscountDetail params={params} />
    </Suspense>
  );
}

async function DiscountDetail({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, discountId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'marketing:read')) {
    return <Alert severity="info">Tu rol no permite ver los descuentos.</Alert>;
  }
  let discount;
  try {
    discount = await getDiscount(tenant, discountId);
  } catch (error) {
    if (error instanceof ApiError) return <Alert severity="error">{error.message}</Alert>;
    throw error;
  }
  if (!discount) notFound();
  const shops = await getShopOptions(tenant);

  return (
    <DiscountForm
      // Guardado (aquí o en Shopify) = formulario nuevo con esos datos.
      key={`${discount.id}-${discount.updatedAt}-${discount.status}`}
      tenant={tenant}
      listPath={`/${tenant}/${shop}/marketing/discounts`}
      discount={discount}
      shops={[]}
      fixedShopId={discount.shop.id}
      canWrite={can(membership, 'marketing:write')}
      myshopifyDomain={shops.find((s) => s.id === discount.shop.id)?.myshopifyDomain ?? null}
    />
  );
}
