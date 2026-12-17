import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * false en el servidor y en la primera pasada del navegador; true después. Para lo que depende del
 * navegador (zona horaria, "hace 3 días"): así no hay error de hidratación por textos distintos.
 */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
