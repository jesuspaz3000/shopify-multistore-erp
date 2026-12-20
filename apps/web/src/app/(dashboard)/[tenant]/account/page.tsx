import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { AccountSkeleton } from '@/components/skeletons';
import { getAccountProfile, getAccountSessions } from '@/features/account/api/account.server';
import AccountView from '@/features/account/components/AccountView';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Mi perfil' };

type Props = PageProps<'/[tenant]/account'>;

// Mi perfil: es de la cuenta (vale en todas las empresas); la empresa de la URL solo da el contexto (rol actual).
export default function AccountPage({ params }: Props) {
  return (
    <Suspense fallback={<AccountSkeleton />}>
      <AccountSection params={params} />
    </Suspense>
  );
}

async function AccountSection({ params }: Pick<Props, 'params'>) {
  const { tenant } = await params;
  const [me, profile, sessions] = await Promise.all([getMe(), getAccountProfile(), getAccountSessions()]);
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!me || !membership) notFound();

  return <AccountView profile={profile} sessions={sessions} memberships={me.memberships} membership={membership} />;
}
