import assert from 'node:assert/strict';
import test from 'node:test';
import { body, file } from '../scripts/release-notes.mjs';

const old = '## 1.0.0 — 2026-01-01\n\n- Old.\n';

test('the notes under Unreleased move under their version', () => {
  const log = `# Changelog\n\n## Unreleased\n\n- New.\n\n${old}`;
  assert.equal(body(log), '- New.');
  assert.deepEqual(file(log, '1.1.0', '2026-02-02'), {
    text: `# Changelog\n\n## Unreleased\n\n## 1.1.0 — 2026-02-02\n\n- New.\n\n${old}`,
    kept: 0,
  });
});

test('a note added since the release stays, with its heading', () => {
  const log = `# Changelog\n\n## Unreleased\n\n### Fixed\n\n- Shipped.\n- Later.\n\n${old}`;
  assert.deepEqual(file(log, '1.1.0', '2026-02-02', '### Fixed\n\n- Shipped.\n'), {
    text: `# Changelog\n\n## Unreleased\n\n### Fixed\n\n- Later.\n\n## 1.1.0 — 2026-02-02\n\n### Fixed\n\n- Shipped.\n\n${old}`,
    kept: 1,
  });
});

test('no heading and no notes are errors', () => {
  assert.throws(() => body(old), /no "## Unreleased"/);
  assert.equal(body(`## Unreleased\n\n${old}`), '');
  assert.throws(() => file(`## Unreleased\n\n${old}`, '1.1.0', 'x'), /no notes/);
});
