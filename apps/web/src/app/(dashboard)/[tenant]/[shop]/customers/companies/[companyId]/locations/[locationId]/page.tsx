import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getCompany } from '@/features/companies/api/companies.server';
import LocationForm from '@/features/companies/components/LocationForm';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Sucursal' };

type Props = PageProps<'/[tenant]/[shop]/customers/companies/[companyId]/locations/[locationId]'>;

export default function LocationPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <Location params={params} />
    </Suspense>
  );
}

async function Location({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, companyId, locationId: rawLocationId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }
  const company = await getCompany(tenant, companyId);
  if (!company) notFound();
  const locationId = Number(rawLocationId);
  if (!company.locations.some((l) => l.id === locationId)) notFound();

  return (
    <LocationForm
      key={`${company.id}-${company.version}`}
      tenant={tenant}
      companyPath={`/${tenant}/${shop}/customers/companies/${company.id}`}
      company={company}
      locationId={locationId}
      canWrite={can(membership, 'customers:write')}
    />
  );
}
