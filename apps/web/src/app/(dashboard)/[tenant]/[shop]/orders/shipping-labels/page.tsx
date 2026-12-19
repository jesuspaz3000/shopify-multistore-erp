import type { Metadata } from 'next';
import ComingSoon from '@/components/layout/ComingSoon';

export const metadata: Metadata = { title: 'Etiquetas de envío' };

export default function ShippingLabelsPage() {
  return (
    <ComingSoon
      title="Etiquetas de envío"
      description="Las etiquetas de envío de tus pedidos, como en Shopify."
      items={['Etiquetas compradas por pedido, con su transportista y número de seguimiento.', 'Estado de cada etiqueta: comprada, impresa o anulada.', 'Acceso directo al pedido de cada etiqueta.']}
    />
  );
}
