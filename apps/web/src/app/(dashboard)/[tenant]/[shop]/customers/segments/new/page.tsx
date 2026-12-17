import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getShopOptions } from '@/features/shops/api/shops.server';
import SegmentEditor from '@/features/segments/components/SegmentEditor';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Nuevo segmento' };

type Props = PageProps<'/[tenant]/[shop]/customers/segments/new'>;

export default function NewSegmentPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <NewSegment params={params} />
    </Suspense>
  );
}

async function NewSegment({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:write')) {
    return <Alert severity="info">Tu rol no permite crear segmentos.</Alert>;
  }
  const shops = (await getShopOptions(tenant)).filter((s) => s.connected);
  const current = shops.find((s) => s.handle === shop);

  return (
    <SegmentEditor
      tenant={tenant}
      listPath={`/${tenant}/${shop}/customers/segments`}
      customersPath={`/${tenant}/${shop}/customers`}
      segment={null}
      initialPreview={null}
      shops={shops}
      fixedShopId={current?.id ?? null}
      canWrite
    />
  );
}
