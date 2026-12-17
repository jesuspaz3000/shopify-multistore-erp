// Genera src/features/customers/emoji-es.json (selector de emojis de los comentarios) desde emojibase-data (MIT).
// Solo emojis hasta Unicode 15.0 (los que Windows, macOS, Android e iOS actuales ya dibujan), sin "componentes"
// (tonos de piel sueltos) y con nombre + etiquetas en español para buscar.
// Uso: node apps/web/scripts/generate-emoji.mjs
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const compact = require('emojibase-data/es/compact.json');
const data = require('emojibase-data/es/data.json');
const version = new Map(data.map((e) => [e.hexcode, e.version]));

const MAX_VERSION = 15;
const COMPONENT = 2;
const out = compact
  .filter((e) => e.group !== undefined && e.group !== COMPONENT && (version.get(e.hexcode) ?? 99) <= MAX_VERSION)
  .sort((a, b) => a.order - b.order)
  .map((e) => [e.group, e.unicode, e.label, (e.tags ?? []).join(' ')]);

const target = new URL('../src/features/customers/emoji-es.json', import.meta.url);
writeFileSync(target, JSON.stringify(out));
console.log(`${out.length} emojis -> ${target.pathname}`);
