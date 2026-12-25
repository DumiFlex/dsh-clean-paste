/* Reads and files the hand-written notes under "## Unreleased" in CHANGELOG.md.
     node scripts/release-notes.mjs body                     prints them
     node scripts/release-notes.mjs file 1.5.0 [notes.md]    moves them under "## 1.5.0 — date"
   With notes.md (what shipped), lines added since then stay under Unreleased.
   "file" prints how many lines stayed. */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HEADING = '## Unreleased\n';
const lf = (text) => text.replace(/\r\n/g, '\n');

function split(changelog) {
  const at = `\n${changelog}`.indexOf(`\n${HEADING}`);
  if (at < 0) throw new Error('CHANGELOG.md has no "## Unreleased" heading.');
  const start = at + HEADING.length;
  const next = changelog.slice(start).search(/^## /m);
  const end = next < 0 ? changelog.length : start + next;
  return [changelog.slice(0, start), changelog.slice(start, end).trim(), changelog.slice(end)];
}

export const body = (changelog) => split(lf(changelog))[1];

/** The lines that did not ship. A "###" heading stays only when a line under it does. */
export function left(now, shipped) {
  const gone = new Map();
  for (const line of lf(shipped).split('\n')) gone.set(line, (gone.get(line) ?? 0) + 1);
  const out = [];
  let heading = null;
  for (const line of lf(now).split('\n')) {
    if (/^###/.test(line)) heading = line;
    else if (line.trim() && gone.get(line) > 0) gone.set(line, gone.get(line) - 1);
    else if (line.trim()) {
      if (heading) out.push(...(out.length ? ['', heading, ''] : [heading, '']));
      heading = null;
      out.push(line);
    }
  }
  return out;
}

export function file(changelog, version, date, shipped) {
  const [head, now, rest] = split(lf(changelog));
  const notes = lf(shipped ?? now).trim();
  if (!notes) throw new Error('There are no notes to file.');
  const stay = left(now, notes);
  const parts = [head.trimEnd(), stay.join('\n'), `## ${version} — ${date}`, notes, rest.trim()];
  return { text: `${parts.filter(Boolean).join('\n\n')}\n`, kept: stay.filter((l) => l && !/^###/.test(l)).length };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [what, version, shipped] = process.argv.slice(2);
  const changelog = readFileSync('CHANGELOG.md', 'utf8');
  if (what === 'body') console.log(body(changelog));
  else if (what === 'file' && version) {
    const date = new Date().toISOString().slice(0, 10);
    const done = file(changelog, version, date, shipped && readFileSync(shipped, 'utf8'));
    writeFileSync('CHANGELOG.md', done.text);
    console.log(done.kept);
  } else {
    console.error('Use: release-notes.mjs body | file <version> [notes.md]');
    process.exit(1);
  }
}
