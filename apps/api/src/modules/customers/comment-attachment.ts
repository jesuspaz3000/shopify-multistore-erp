import { sniffImage } from '../../shared/storage/image-sniff.js';

export type SniffedAttachment = { contentType: string; ext: string; isImage: boolean };

const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OFFICE: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const TEXT: Record<string, string> = { txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8' };

const extension = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]?.toLowerCase() ?? '';

function isUtf8Text(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

/**
 * Tipo REAL de un adjunto por su contenido (el que declara el navegador no se usa): imágenes, PDF,
 * documentos de Office (zip) y texto/CSV en UTF-8. null = no permitido.
 */
export function sniffAttachment(buf: Buffer, name: string): SniffedAttachment | null {
  const image = sniffImage(buf);
  if (image) return { contentType: image.mimeType, ext: image.ext, isImage: true };
  if (buf.toString('latin1', 0, 5) === '%PDF-') return { contentType: 'application/pdf', ext: 'pdf', isImage: false };
  const ext = extension(name);
  if (OFFICE[ext] && ZIP.every((b, i) => buf[i] === b)) return { contentType: OFFICE[ext], ext, isImage: false };
  if (TEXT[ext] && isUtf8Text(buf)) return { contentType: TEXT[ext], ext, isImage: false };
  return null;
}

/** Nombre para guardar y mostrar: sin rutas ni caracteres de control, con largo acotado. */
export function cleanFileName(name: string | undefined, fallbackExt: string): string {
  const base = (name ?? '')
    .split(/[\\/]/)
    .pop()!
    .split('')
    .filter((c) => c.charCodeAt(0) > 31 && c.charCodeAt(0) !== 127 && c !== '"')
    .join('')
    .trim();
  if (!base) return `archivo.${fallbackExt}`;
  if (base.length <= 200) return base;
  const ext = extension(base);
  return ext ? `${base.slice(0, 190)}.${ext}` : base.slice(0, 200);
}
