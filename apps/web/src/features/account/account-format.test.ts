import { describe, expect, it } from 'vitest';
import { relativeTime } from './account-format';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const ago = (seconds: number) => new Date(NOW - seconds * 1000).toISOString();

describe('relativeTime', () => {
  it('menos de un minuto es "ahora"', () => {
    expect(relativeTime(ago(20), NOW)).toBe('ahora');
  });

  it('elige la unidad más grande que cabe', () => {
    expect(relativeTime(ago(5 * 60), NOW)).toBe('hace 5 minutos');
    expect(relativeTime(ago(3 * 3600), NOW)).toBe('hace 3 horas');
    expect(relativeTime(ago(86_400), NOW)).toBe('ayer');
    expect(relativeTime(ago(14 * 86_400), NOW)).toBe('hace 2 semanas');
  });
});
