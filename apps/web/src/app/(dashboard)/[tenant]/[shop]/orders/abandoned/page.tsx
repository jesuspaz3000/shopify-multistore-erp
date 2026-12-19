import type { Metadata } from 'next';
import ComingSoon from '@/components/layout/ComingSoon';

export const metadata: Metadata = { title: 'Pedidos abandonados' };

export default function AbandonedCheckoutsPage() {
  return (
    <ComingSoon
      title="Pedidos abandonados"
      description="Los pagos que tus clientes empezaron en la tienda online y no terminaron."
      items={['Lista con el cliente, la fecha, los productos y el total.', 'Estado de recuperación (recuperado o no).', 'Enlace de recuperación para enviárselo al cliente.']}
    />
  );
}
