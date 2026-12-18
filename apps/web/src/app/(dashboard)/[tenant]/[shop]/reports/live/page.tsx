import type { Metadata } from 'next';
import ComingSoon from '@/components/layout/ComingSoon';

export const metadata: Metadata = { title: 'Vista en tiempo real' };

export default function LiveViewPage() {
  return (
    <ComingSoon
      title="Vista en tiempo real"
      description="Lo que pasa ahora mismo en la tienda: visitantes, sesiones, carritos y pedidos de los últimos minutos."
      items={['Visitantes activos y de dónde vienen', 'Ventas, sesiones y pedidos del día al momento', 'Comportamiento de los clientes: carrito, pago y compra']}
    />
  );
}
