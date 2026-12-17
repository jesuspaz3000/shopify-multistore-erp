import type { Metadata } from 'next';
import ComingSoon from '@/components/layout/ComingSoon';

export const metadata: Metadata = { title: 'Campañas' };

export default function CampaignsPage() {
  return (
    <ComingSoon
      title="Campañas"
      description="Campañas de marketing sincronizadas con Shopify (las que crea el ERP), con su presupuesto, enlaces con UTM y lo que venden."
      items={['Lista de campañas con ventas, pedidos y sesiones', 'Crear y editar: canal, táctica, presupuesto, enlace y UTM', 'Se envían a Shopify y sus ventas aparecen en Atribución']}
    />
  );
}
