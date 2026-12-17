import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import { getCompany } from '@/features/companies/api/companies.server';
import CompanyDetail from '@/features/companies/components/CompanyDetail';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Empresa' };

type Props = PageProps<'/[tenant]/[shop]/customers/companies/[companyId]'>;

export default function CompanyPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <Company params={params} />
    </Suspense>
  );
}

async function Company({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, companyId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:read')) {
    return <Alert severity="info">Tu rol no permite ver los clientes.</Alert>;
  }
  const company = await getCompany(tenant, companyId);
  if (!company) notFound();

  return (
    <CompanyDetail
      // Otra versión (guardada aquí, por otra persona o en Shopify) = vista nueva con esos datos.
      key={`${company.id}-${company.version}`}
      tenant={tenant}
      listPath={`/${tenant}/${shop}/customers/companies`}
      customersPath={`/${tenant}/${shop}/customers`}
      company={company}
      canWrite={can(membership, 'customers:write')}
    />
  );
}
