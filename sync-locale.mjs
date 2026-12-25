// Regenerates locale/<language>.json: the texts of DSH's plugin page (PAGE_COPY
// below) and the dictionaries embedded in client.js (TILE_COPY + SETTINGS_COPY).
// The client bundle cannot fetch package JSON at boot, so the embedded objects
// are the runtime source and the JSON files are generated mirrors kept in
// parity by this script. Run: node sync-locale.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(root, 'client.js'), 'utf8');

// Name and description on DSH's plugin page. The page shows docs/<language>/README.md.
const PAGE_COPY = {
  en: { title: 'Clean Paste', description: "Keeps large pastes, logs and attached files out of the model's context. Made for local models." },
  zh: { title: 'Clean Paste', description: '不让大段粘贴、日志和附加的文件占满模型的上下文。为本地模型打造。' },
  ja: { title: 'Clean Paste', description: '大きな貼り付け、ログ、添付ファイルでモデルのコンテキストが埋まるのを防ぎます。ローカルモデル向けです。' },
  es: { title: 'Clean Paste', description: 'Evita que los textos pegados grandes, los registros y los archivos adjuntos llenen el contexto del modelo. Pensado para modelos locales.' },
  fr: { title: 'Clean Paste', description: 'Évite que les gros textes collés, les journaux et les fichiers joints remplissent le contexte du modèle. Pensé pour les modèles locaux.' },
  de: { title: 'Clean Paste', description: 'Hält große eingefügte Texte, Logs und angehängte Dateien aus dem Kontext des Modells heraus. Gemacht für lokale Modelle.' },
  ru: { title: 'Clean Paste', description: 'Не даёт большим вставкам, логам и прикреплённым файлам занимать контекст модели. Сделан для локальных моделей.' },
  pt: { title: 'Clean Paste', description: 'Evita que textos colados grandes, logs e arquivos anexados encham o contexto do modelo. Feito para modelos locais.' },
};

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

for (const [lang, page] of Object.entries(PAGE_COPY)) {
  if (!tile[lang] || !settings[lang]) throw new Error('no texts in client.js for: ' + lang);
  const clash = Object.keys(tile[lang]).filter((k) => Object.hasOwn(settings[lang], k));
  if (clash.length) throw new Error('key clash between TILE_COPY and SETTINGS_COPY: ' + clash.join(','));
  const meta = lang === 'en' ? page : { ...page, detail: 'docs/' + lang + '/README.md' };
  const merged = { meta, ...tile[lang], ...settings[lang] };
  fs.writeFileSync(path.join(root, 'locale', lang + '.json'), JSON.stringify(merged, null, 2) + '\n');
  console.log(lang + ': ' + Object.keys(merged).length + ' keys');
}
