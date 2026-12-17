import { describe, expect, it } from 'vitest';
import { cleanFileName, sniffAttachment } from './comment-attachment.js';

const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

describe('sniffAttachment', () => {
  it('reconoce imágenes y PDF por su contenido, sin importar el nombre', () => {
    expect(sniffAttachment(png, 'foto.pdf')).toEqual({ contentType: 'image/png', ext: 'png', isImage: true });
    expect(sniffAttachment(Buffer.from('%PDF-1.7\n...'), 'x.bin')).toEqual({ contentType: 'application/pdf', ext: 'pdf', isImage: false });
  });

  it('acepta Office solo si es un zip, y texto solo si es UTF-8 sin binario', () => {
    expect(sniffAttachment(Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8]), 'lista.xlsx')?.ext).toBe('xlsx');
    expect(sniffAttachment(Buffer.from('no es zip, solo texto'), 'lista.xlsx')).toBeNull();
    expect(sniffAttachment(Buffer.from('sku,precio\nA-1,10\n'), 'precios.csv')?.contentType).toBe('text/csv; charset=utf-8');
    expect(sniffAttachment(Buffer.from([0x61, 0x00, 0x62]), 'nota.txt')).toBeNull();
  });

  it('rechaza HTML, scripts y ejecutables aunque se llamen .txt o .jpg', () => {
    expect(sniffAttachment(Buffer.from('<html><script>alert(1)</script></html>'), 'pagina.html')).toBeNull();
    expect(sniffAttachment(Buffer.from('<svg onload="x()"></svg>'), 'imagen.jpg')).toBeNull();
    expect(sniffAttachment(Buffer.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, 4, 0, 0, 0]), 'programa.exe')).toBeNull();
  });
});

describe('cleanFileName', () => {
  it('quita rutas, comillas y caracteres de control', () => {
    expect(cleanFileName('C:\\fakepath\\cotización "final".pdf', 'pdf')).toBe('cotización final.pdf');
    expect(cleanFileName('../../etc/pass\u0000wd.txt', 'txt')).toBe('passwd.txt');
    expect(cleanFileName('  ', 'png')).toBe('archivo.png');
  });

  it('acorta nombres largos conservando la extensión', () => {
    const name = cleanFileName(`${'a'.repeat(300)}.docx`, 'docx');
    expect(name.length).toBeLessThanOrEqual(200);
    expect(name.endsWith('.docx')).toBe(true);
  });
});
