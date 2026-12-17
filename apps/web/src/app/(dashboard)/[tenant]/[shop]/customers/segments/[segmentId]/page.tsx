import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getSegment, previewSegmentOnServer } from '@/features/segments/api/segments.server';
import SegmentEditor from '@/features/segments/components/SegmentEditor';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Segmento' };

type Props = PageProps<'/[tenant]/[shop]/customers/segments/[segmentId]'>;

export default function SegmentPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <SegmentDetail params={params} />
    </Suspense>
  );
}

async function SegmentDetail({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, segmentId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }
  const segment = await getSegment(tenant, segmentId);
  if (!segment) notFound();
  const preview = await previewSegmentOnServer(tenant, { query: segment.query, shopId: segment.shop?.id ?? null });

  return (
    <SegmentEditor
      // Otra versión (guardada aquí, por otra persona o en Shopify) = editor nuevo con esos datos.
      key={`${segment.id}-${segment.version}`}
      tenant={tenant}
      listPath={`/${tenant}/${shop}/customers/segments`}
      customersPath={`/${tenant}/${shop}/customers`}
      segment={segment}
      initialPreview={preview}
      shops={[]}
      fixedShopId={segment.shop?.id ?? null}
      canWrite={can(membership, 'customers:write')}
    />
  );
}
