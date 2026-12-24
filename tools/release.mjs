/* Gets a release ready, on a branch for dev:
     npm run release            the next version, picked from the commits since the last one
     npm run release -- 0.5.0   a version of your own
   It raises the version in package.json and gives "## Next" in CHANGELOG.md its number.
   Once that is in main, .github/workflows/publish.yml does the rest.
   `node tools/release.mjs --notes 0.5.0` prints what the changelog says about a version. */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const read = (f) => readFileSync(new URL(f, root), 'utf8');
const write = (f, text) => writeFileSync(new URL(f, root), text);
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

/** The version after these commits: `feat` raises the middle number, a `!` the first one (the middle one before 1.0). */
export function next(version, subjects) {
  const [a, b, c] = version.split('.').map(Number);
  const breaking = subjects.some((s) => /^\w+(\(.+\))?!:/.test(s));
  if (breaking && a > 0) return `${a + 1}.0.0`;
  return breaking || subjects.some((s) => /^feat(\(.+\))?:/.test(s)) ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
}

/** What the changelog says under a heading: "Next", or a version with or without a date behind it. */
export function notes(changelog, name) {
  const parts = changelog.replace(/\r\n/g, '\n').split(/^## /m).slice(1);
  const part = parts.find((p) => p.split('\n', 1)[0].split(' ', 1)[0] === name);
  return part ? part.slice(part.indexOf('\n') + 1).trim() : '';
}

/** "## Next" gets its number and date. */
export function named(changelog, version, date) {
  if (!notes(changelog, 'Next')) throw new Error('CHANGELOG.md has nothing under "## Next". Write what is new for the people who use the plugin.');
  return changelog.replace(/^## Next$/m, `## ${version} — ${date}`);
}

function release(wish) {
  const pack = read('package.json');
  const was = JSON.parse(pack).version;
  git('fetch', '-q', '--tags', 'origin');
  if (!git('tag', '-l', `v${was}`)) throw new Error(`v${was} isn't released yet.`);
  if (wish && !/^\d+\.\d+\.\d+$/.test(wish)) throw new Error(`"${wish}" is no version.`);
  const version = wish || next(was, git('log', '--no-merges', '--format=%s', `v${was}..HEAD`).split('\n'));
  write('CHANGELOG.md', named(read('CHANGELOG.md'), version, new Date().toISOString().slice(0, 10)));
  write('package.json', pack.replace(`"version": "${was}"`, `"version": "${version}"`));
  return version;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [arg, version] = process.argv.slice(2);
  try {
    if (arg === '--notes') console.log(notes(read('CHANGELOG.md'), version));
    else console.log(`Now a pull request into dev: "chore: release ${release(arg)}"`);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
