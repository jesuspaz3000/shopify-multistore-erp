'use client';

import Button, { type ButtonProps } from '@mui/material/Button';
import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import Link from './Link';

type Props = Omit<ButtonProps<typeof Link>, 'component' | 'href' | 'loading' | 'loadingPosition' | 'onNavigate'> & { href: string };

/**
 * Botón que lleva a otra página: desde el click muestra el indicador de carga y queda desactivado hasta
 * que la página de destino está lista. Sigue siendo un enlace (Ctrl+click abre otra pestaña, sin cargar).
 */
export default function LinkButton({ href, ...props }: Props) {
  const router = useRouter();
  const [navigating, startTransition] = useTransition();
  return (
    <Button
      {...props}
      component={Link}
      href={href}
      loading={navigating}
      loadingPosition={props.startIcon ? 'start' : 'center'}
      onNavigate={(event: { preventDefault: () => void }) => {
        // Navega en una transición propia: dura hasta que se muestra la página.
        event.preventDefault();
        startTransition(() => router.push(href));
      }}
    />
  );
}
