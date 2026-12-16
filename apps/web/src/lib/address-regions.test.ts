import { describe, expect, it } from 'vitest';
import { countryZones, findZone, joinPhone, splitPhone, zoneLabel } from './address-regions';

describe('regiones de Shopify', () => {
  it('Perú tiene sus regiones con el código que usa Shopify; Alemania no pide región', () => {
    expect(countryZones('PE').find((z) => z.code === 'PE-LMA')).toBeTruthy();
    expect(zoneLabel('PE')).toBe('Región');
    expect(zoneLabel('US')).toBe('Estado');
    expect(countryZones('DE')).toEqual([]);
  });

  it('encuentra la región por código o, en direcciones antiguas, por nombre', () => {
    expect(findZone('PE', 'PE-ARE', '')?.name).toBe('Arequipa');
    expect(findZone('PE', '', 'arequipa')?.code).toBe('PE-ARE');
    expect(findZone('PE', 'XX', '')).toBeNull();
  });
});

describe('teléfono con prefijo', () => {
  it('separa y une el número', () => {
    expect(splitPhone('+51987654321', 'PE')).toEqual({ country: 'PE', number: '987654321' });
    expect(splitPhone('+14155550100', null)).toEqual({ country: 'US', number: '4155550100' });
    expect(splitPhone('+14165550100', 'CA')).toEqual({ country: 'CA', number: '4165550100' });
    expect(splitPhone('', 'PE')).toEqual({ country: 'PE', number: '' });
    expect(joinPhone('PE', '987 654 321')).toBe('+51987 654 321');
    expect(joinPhone('GB', '07700900123')).toBe('+447700900123');
    expect(joinPhone('IT', '0612345678')).toBe('+390612345678');
    expect(joinPhone('PE', '+34600000000')).toBe('+34600000000');
    expect(joinPhone('PE', '  ')).toBe('');
  });
});
