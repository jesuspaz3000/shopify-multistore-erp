import Alert from '@mui/material/Alert';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import CompanyForm from '@/features/companies/components/CompanyForm';
import { getShopOptions } from '@/features/shops/api/shops.server';
import { can } from '@/features/tenant/permissions';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Nueva empresa' };

type Props = PageProps<'/[tenant]/[shop]/customers/companies/new'>;

export default function NewCompanyPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <NewCompany params={params} />
    </Suspense>
  );
}

async function NewCompany({ params }: Pick<Props, 'params'>) {
  const { tenant, shop } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'customers:write')) {
    return <Alert severity="info">Tu rol no permite crear empresas.</Alert>;
  }
  const shops = (await getShopOptions(tenant)).filter((s) => s.connected);
  const current = shops.find((s) => s.handle === shop);

  return <CompanyForm tenant={tenant} listPath={`/${tenant}/${shop}/customers/companies`} shops={shops} fixedShopId={current?.id ?? null} />;
}
