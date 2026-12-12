// Regenerates locale/en.json and locale/zh.json from the dictionaries embedded
// in client.js (TILE_COPY + SETTINGS_COPY). The client bundle cannot fetch
// package JSON at boot, so the embedded objects are the runtime source and the
// JSON files are generated mirrors kept in parity by this script.
// Run: node sync-locale.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(root, 'client.js'), 'utf8');

function literal(name) {
  const start = src.indexOf('const ' + name + ' = {');
  if (start < 0) throw new Error('literal not found: ' + name);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start + ('const ' + name + ' = ').length, i + 1); }
  }
  throw new Error('unbalanced literal: ' + name);
}

const tile = new Function('return ' + literal('TILE_COPY'))();
const settings = new Function('return ' + literal('SETTINGS_COPY'))();

for (const lang of ['en', 'zh']) {
  const merged = { ...tile[lang], ...settings[lang] };
  const clash = Object.keys(tile[lang]).filter((k) => Object.hasOwn(settings[lang], k));
  if (clash.length) throw new Error('key clash between TILE_COPY and SETTINGS_COPY: ' + clash.join(','));
  fs.writeFileSync(path.join(root, 'locale', lang + '.json'), JSON.stringify(merged, null, 2) + '\n');
  console.log(lang + ': ' + Object.keys(merged).length + ' keys');
}