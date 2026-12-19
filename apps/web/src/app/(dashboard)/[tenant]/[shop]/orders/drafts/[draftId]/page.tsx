import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ProductFormSkeleton } from '@/components/skeletons';
import Link from '@/components/ui/Link';
import LinkButton from '@/components/ui/LinkButton';
import { getDraftOrder } from '@/features/orders/api/orders.server';
import OrderCreate from '@/features/orders/components/OrderCreate';
import { DraftStatusBadge } from '@/features/orders/order-labels';
import { can } from '@/features/tenant/permissions';
import { ApiError } from '@/lib/http/errors';
import { getMe } from '@/lib/session';

export const metadata: Metadata = { title: 'Borrador' };

type Props = PageProps<'/[tenant]/[shop]/orders/drafts/[draftId]'>;

export default function DraftPage({ params }: Props) {
  return (
    <Suspense fallback={<ProductFormSkeleton />}>
      <Draft params={params} />
    </Suspense>
  );
}

async function Draft({ params }: Pick<Props, 'params'>) {
  const { tenant, shop, draftId } = await params;
  const me = await getMe();
  const membership = me?.memberships.find((m) => m.slug === tenant);
  if (!membership) notFound();
  if (!can(membership, 'orders:read')) {
    return <Alert severity="info">Tu rol no permite ver los pedidos.</Alert>;
  }
  let draft;
  try {
    draft = await getDraftOrder(tenant, draftId);
  } catch (error) {
    return <Alert severity="error">{error instanceof ApiError ? error.message : 'No se pudo leer el borrador de Shopify.'}</Alert>;
  }
  if (!draft) notFound();
  const ordersPath = `/${tenant}/${shop}/orders`;

  // Completado o sin permiso de edición: solo lectura, con el enlace al pedido.
  if (draft.status === 'COMPLETED' || !can(membership, 'orders:write')) {
    return (
      <Box sx={{ maxWidth: 1100, mx: 'auto' }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
          <IconButton component={Link} href={`${ordersPath}/drafts`} aria-label="Volver a borradores">
            <ArrowBackIcon />
          </IconButton>
          <Typography variant="h5" component="h1" sx={{ fontWeight: 600 }}>
            {draft.name}
          </Typography>
          <DraftStatusBadge status={draft.status} />
        </Stack>
        {draft.order ? (
          <Alert
            severity="success"
            action={
              <LinkButton color="inherit" size="small" href={`${ordersPath}/${draft.order.id}`}>
                Ver pedido
              </LinkButton>
            }
          >
            Este borrador ya se convirtió en el pedido {draft.order.name}.
          </Alert>
        ) : (
          <Alert severity="info">Tu rol no permite editar borradores.</Alert>
        )}
      </Box>
    );
  }

  return <OrderCreate key={draft.updatedAt} tenant={tenant} listPath={ordersPath} shops={[{ id: draft.shop.id, name: draft.shop.name, currency: draft.shop.currency }]} existing={draft} />;
}
