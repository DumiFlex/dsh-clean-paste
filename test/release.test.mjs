import test from 'node:test';
import assert from 'node:assert/strict';
import { named, next, notes } from '../tools/release.mjs';

test('the next version follows the commits', () => {
  assert.equal(next('0.4.1', ['docs: x', 'fix: y']), '0.4.2');
  assert.equal(next('0.4.1', ['fix: y', 'feat(client): z']), '0.5.0');
  assert.equal(next('0.4.1', ['feat!: z']), '0.5.0', 'before 1.0 a breaking change raises the middle number');
  assert.equal(next('1.4.1', ['fix(host)!: z']), '2.0.0');
});

test('"Next" gets its number and date, and is refused when empty', () => {
  const log = '# Changelog\n\n## Next\n\n- New.\n\n## 0.4.1 — 2026-12-24\n\n- Old.\n';
  const done = named(log, '0.4.2', '2026-12-25');
  assert.match(done, /^## 0\.4\.2 — 2026-12-25$/m);
  assert.equal(notes(done, '0.4.2'), '- New.');
  assert.equal(notes(done, '0.4.1'), '- Old.');
  assert.equal(notes(done, '0.4'), '');
  assert.throws(() => named('# Changelog\n\n## Next\n\n## 0.4.1\n\n- Old.\n', '0.4.2', 'x'), /nothing under/);
});
