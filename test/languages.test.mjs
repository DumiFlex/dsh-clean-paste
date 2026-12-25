import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const LANGUAGES = ['en', 'zh', 'ja', 'es', 'fr', 'de', 'ru', 'pt'];
const read = (path) => fs.readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const texts = (language) => JSON.parse(read('locale/' + language + '.json'));
const places = (text) => (text.match(/\{\w+\}/g) || []).sort();

test('every language of DSH has every text, with the same places', () => {
  const { meta, ...english } = texts('en');
  assert.ok(meta.title && meta.description);
  for (const language of LANGUAGES.slice(1)) {
    const { meta: page, ...own } = texts(language);
    assert.ok(page.title && page.description, language);
    assert.deepEqual(Object.keys(own), Object.keys(english), language);
    for (const [key, text] of Object.entries(own)) {
      assert.ok(text.trim(), language + ' ' + key);
      assert.deepEqual(places(text), places(english[key]), language + ' ' + key);
    }
  }
});

test('every language has a README that ships and has the same parts as the English one', () => {
  assert.ok(JSON.parse(read('package.json')).files.includes('docs/*/README.md'));
  const shape = (text) => ({
    headings: text.match(/^#+ /gm), pictures: text.match(/[\w-]+\.png/g), rows: text.match(/^\| /gm).length,
    points: text.match(/^- /gm).length, keys: text.match(/\| `\w+` \| /g), code: text.match(/^```[^]*?^```/gm),
  });
  for (const language of LANGUAGES.slice(1)) {
    assert.equal(texts(language).meta.detail, 'docs/' + language + '/README.md');
    assert.deepEqual(shape(read('docs/' + language + '/README.md')), shape(read('README.md')), language);
  }
});
