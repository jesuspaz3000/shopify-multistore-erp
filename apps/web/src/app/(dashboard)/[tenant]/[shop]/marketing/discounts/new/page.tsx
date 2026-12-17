import { DISCOUNT_TYPES } from '@erp/contracts';
import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import DiscountForm from '@/features/discounts/components/DiscountForm';
import type { EditableType } from '@/features/discounts/discount-form-state';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';
import { firstParam } from '@/lib/table-query';

export const metadata: Metadata = { title: 'Crear descuento' };

type Props = PageProps<'/[tenant]/[shop]/marketing/discounts/new'>;

export default function NewDiscountPage({ params, searchParams }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <NewDiscount params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function NewDiscount({ params, searchParams }: Pick<Props, 'params' | 'searchParams'>) {
  const [{ tenant, shop }, search] = await Promise.all([params, searchParams]);
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'marketing:write')) {
    return <Alert severity="info">Tu rol no permite crear descuentos.</Alert>;
  }
  const requested = firstParam(search, 'type');
  const type: EditableType = DISCOUNT_TYPES.find((t) => t === requested) ?? 'PRODUCT';
  const all = await getShopOptions(tenant);
  const shops = all.filter((s) => s.connected);
  const current = shops.find((s) => s.handle === shop);
  if (!shops.length || (shop !== 'all' && !current)) {
    return <Alert severity="info">Conecta la tienda con Shopify para crear descuentos.</Alert>;
  }

  return (
    <DiscountForm
      key={type}
      tenant={tenant}
      listPath={`/${tenant}/${shop}/marketing/discounts`}
      discount={null}
      newType={type}
      shops={shops}
      fixedShopId={current?.id ?? null}
      canWrite
    />
  );
}
