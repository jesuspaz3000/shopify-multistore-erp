'use client';

import { usePathname } from 'next/navigation';
import NavigationSkeleton from '@/components/layout/NavigationSkeleton';

// El mismo skeleton que el menú muestra desde el click: así no parpadea al pasar de uno a otro.
export default function Loading() {
  return <NavigationSkeleton path={usePathname()} />;
}
