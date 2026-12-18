import type { Metadata } from 'next';
import ComingSoon from '@/components/layout/ComingSoon';

export const metadata: Metadata = { title: 'Informes' };

export default function ReportsListPage() {
  return (
    <ComingSoon
      title="Informes"
      description="Los informes de Shopify (ventas, clientes, inventario, pedidos…) con sus filtros, leídos en vivo de la tienda."
      items={['Lista de informes por categoría, como en Shopify', 'Cada informe con su tabla y gráfico, periodo y comparación', 'Exportar a CSV']}
    />
  );
}
