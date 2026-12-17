import type { CommentRef } from '@erp/contracts';
import { describe, expect, it } from 'vitest';
import { splitRefs } from './CommentContent';

const ana: CommentRef = { type: 'user', id: 1, label: 'Ana Pérez' };
const tabla: CommentRef = { type: 'product', id: 7, label: 'Tabla' };
const tablaPro: CommentRef = { type: 'product', id: 8, label: 'Tabla Pro' };

describe('splitRefs', () => {
  it('convierte cada @mención y #referencia en un trozo propio', () => {
    expect(splitRefs('Hola @Ana Pérez, mira #Tabla.', [ana, tabla])).toEqual(['Hola ', ana, ', mira ', tabla, '.']);
  });

  it('prefiere la referencia más larga si empiezan igual', () => {
    expect(splitRefs('#Tabla Pro y #Tabla', [tabla, tablaPro])).toEqual([tablaPro, ' y ', tabla]);
  });

  it('sin la marca @/# no es enlace', () => {
    expect(splitRefs('Ana Pérez y Tabla', [ana, tabla])).toEqual(['Ana Pérez y Tabla']);
  });
});
