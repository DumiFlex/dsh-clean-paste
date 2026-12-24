// What keeps a staged paste out of the model's context (pure functions only).
//
//   buildNote()     the short description the model gets instead of the text
//   capReadValue()  shrinks one `read` result of a staged file to a page
//
// Guidance alone is not enough: DSH's `read` returns up to 2000 lines / 50 KB
// per call, so a model that simply reads the mentioned file gets the whole paste
// back. index.js therefore applies capReadValue to every read of a staged file.

const PREVIEW_LINES = 3;
const LINE_CHARS = 160;
const MAX_HEADINGS = 10;
const MAX_PROBLEMS = 5;
const MAX_SHAPES = 3;
// Full descriptions stop here; further files get one line each.
const NOTE_TOKENS = 1200;
// DSH's `read` cuts longer lines (tool-fs readMaxLineLength default).
const READ_LINE_LIMIT = 2000;

/** Rough token count: ~4 ASCII chars per token, ~2 for other scripts, 1 per CJK char. */
export function estimateTokens(text) {
  let quarter = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    quarter += c < 128 ? 1 : c >= 0x2e80 ? 4 : 2;
  }
  return Math.ceil(quarter / 4);
}

export function lineCount(text) {
  return text.length ? text.split('\n').length : 0;
}

export function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

const slashes = (s) => String(s || '').replace(/\\/g, '/').replace(/\/+$/, '');

/** Path of `file` relative to the staging folder, or null when it is elsewhere. */
export function stagedRelative(workspace, saveDir, file) {
  const win = /^[A-Za-z]:|^\\\\/.test(String(workspace));
  const fold = (s) => (win ? s.toLowerCase() : s);
  const dir = (/^([A-Za-z]:|\/)/.test(saveDir) ? slashes(saveDir) : slashes(workspace) + '/' + slashes(saveDir)) + '/';
  const abs = slashes(file);
  return fold(abs).startsWith(fold(dir)) && abs.length > dir.length ? abs.slice(dir.length) : null;
}

/** Names of staged files mentioned in `text` as @saveDir/name or @"saveDir/name". */
export function mentionedNames(text, saveDir) {
  const dir = slashes(saveDir).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const names = new Set();
  for (const m of text.matchAll(new RegExp(`@(?:"${dir}/([^"/\\n]+)"|${dir}/([^\\s"/]+))`, 'gi'))) {
    names.add(m[1] ?? m[2].replace(/[),.;:!?\]}>'’”]+$/, ''));
  }
  return [...names].filter(Boolean);
}

const clip = (line) => {
  const s = line.replace(/\r$/, '');
  return s.length > LINE_CHARS ? s.slice(0, LINE_CHARS) + '…' : s;
};
const HEADING = /^\s*(?:#{1,4}\s+\S|(?:export\s+|default\s+|async\s+|public\s+|private\s+|static\s+|pub\s+)*(?:function|class|interface|def|fn|func|struct|enum|trait|impl)\s+\w|CREATE\s+(?:TABLE|VIEW|INDEX)\s)/i;
const PROBLEM = /\b(?:ERROR|FATAL|CRITICAL|Traceback|panic(?:ked)?)\b|\b\w*(?:Error|Exception):/;

/** Line-numbered landmarks: headings/definitions, or the error lines of a log. */
function landmarks(lines) {
  const headings = [], problems = [];
  let headingTotal = 0, problemTotal = 0;
  for (let i = PREVIEW_LINES; i < lines.length; i++) {
    if (PROBLEM.test(lines[i])) { if (problemTotal++ < MAX_PROBLEMS) problems.push(i); }
    else if (HEADING.test(lines[i]) && headingTotal++ < MAX_HEADINGS) headings.push(i);
  }
  const out = [];
  const section = (label, found, total) => {
    if (!found.length) return;
    out.push(`${label}${total > found.length ? ` (first ${found.length} of ${total})` : ''}:`);
    for (const i of found) out.push(`${i + 1}: ${clip(lines[i].trim())}`);
  };
  section('Sections', headings, headingTotal);
  section('Error lines', problems, problemTotal);
  return { out, problems: new Set(problems) };
}

/**
 * Repetitive text (logs, above all) in a few lines: the most common line shapes
 * with their counts, and the lines that fit no shape, which are usually the ones
 * worth reading. Empty when the text is not repetitive.
 */
function patterns(lines, known) {
  if (lines.length < 50) return [];
  const shapes = new Map();
  let filled = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    filled++;
    const shape = line.slice(0, 400).replace(/\b(?=[0-9a-f-]*\d)[0-9a-f]{8,}(?:-[0-9a-f]+)*\b|\d+(?:[.,]\d+)*/gi, '#');
    const seen = shapes.get(shape);
    if (seen) seen.count++; else shapes.set(shape, { shape, count: 1, first: i });
  }
  const common = [...shapes.values()].filter((s) => s.count >= 5).sort((a, b) => b.count - a.count);
  const covered = common.reduce((n, s) => n + s.count, 0) / (filled || 1);
  if (covered < 0.5) return [];
  const out = [`Repeated lines (${common.length} shapes, numbers as #):`];
  for (const s of common.slice(0, MAX_SHAPES)) out.push(`${s.count}× ${clip(s.shape)}`);
  if (covered > 0.8) {
    const rare = [...shapes.values()].filter((s) => s.count <= 2 && s.first >= PREVIEW_LINES && !known.has(s.first));
    if (rare.length) out.push(`Unusual lines${rare.length > MAX_PROBLEMS ? ` (first ${MAX_PROBLEMS} of ${rare.length})` : ''}:`);
    for (const s of rare.slice(0, MAX_PROBLEMS)) out.push(`${s.first + 1}: ${clip(lines[s.first].trim())}`);
  }
  return out;
}

/** One line per file, for messages with many of them. */
export function describeBrief(rel, text, bytes) {
  return `${rel} — ${lineCount(text)} lines, ${fmtBytes(bytes)}, ~${estimateTokens(text)} tokens: ${clip(text.trimStart().split('\n', 1)[0]).slice(0, 80)}`;
}

/** Description of one staged text file. */
export function describeText(rel, text, bytes) {
  const lines = text.split('\n');
  const out = [`${rel} — ${lines.length} lines, ${fmtBytes(bytes)}, ~${estimateTokens(text)} tokens`, 'Starts with:'];
  lines.slice(0, PREVIEW_LINES).forEach((l, i) => out.push(`${i + 1}: ${clip(l)}`));
  const marks = landmarks(lines);
  out.push(...marks.out, ...patterns(lines, marks.problems));
  const long = lines.filter((l) => l.length > READ_LINE_LIMIT).length;
  if (long) out.push(`${long} line(s) are longer than ${READ_LINE_LIMIT} characters and get cut by read; use a script to extract from them.`);
  return out.join('\n');
}

/** `canView`: true, false, or null when the model does not say. */
export function describeImage(rel, bytes, canView) {
  const how = canView === false
    ? 'the current model cannot view images; if its content matters, use a tool that reads images for you, or a script or OCR'
    : 'view it with read_image';
  return `${rel} — image, ${fmtBytes(bytes)}; ${how}`;
}

/**
 * The complete note for one message.
 * @param files - `{ full(): string, brief(): string }` in mention order.
 */
export function buildNote(files, pageTokens) {
  let used = 0;
  const parts = files.map((file) => {
    const full = used < NOTE_TOKENS ? file.full() : '';
    const text = full && (used === 0 || used + estimateTokens(full) <= NOTE_TOKENS) ? full : file.brief();
    used += estimateTokens(text);
    return text;
  });
  return [
    'The content below is in files instead of in this message, to save context.',
    ...parts,
    'To answer, first grep the file (pass its path) for what matters, then read only those lines with offset and limit.'
      + (pageTokens > 0 ? ` A read returns about ${pageTokens} tokens at most; continue with the offset it names only if you need more.` : '')
      + ' Go through a whole file only when the task needs all of it.',
  ].join('\n');
}

/**
 * Cut a structured `read` result to about `pageTokens`. DSH re-renders the
 * value and adds its own "Use offset=N to continue" footer, so nothing is lost.
 * Returns null when the result already fits.
 */
export function capReadValue(value, pageTokens) {
  if (!(pageTokens > 0) || !value || !Array.isArray(value.lines)) return null;
  let used = 0, keep = 0;
  for (const line of value.lines) {
    used += estimateTokens(`${line.number}: ${line.text}\n`);
    if (keep > 0 && used > pageTokens) break;
    keep++;
  }
  return keep < value.lines.length ? { ...value, lines: value.lines.slice(0, keep) } : null;
}

const RELEASED = 'were shown here earlier and removed to save context';
/**
 * Replacement text for an old `read` result, or null when it was replaced
 * before. The envelope stays, so DSH keeps drawing its normal read card.
 */
export function releasedReadText(meta, text) {
  if (text.includes(RELEASED) || !Array.isArray(meta?.lines) || !meta.lines.length) return null;
  const first = meta.lines[0].number, last = meta.lines[meta.lines.length - 1].number;
  return `<path>${meta.path}</path>\n<type>file</type>\n<content>\n(Lines ${first}-${last} of ${meta.totalLines} ${RELEASED}. Read again with offset=${first} if you need them.)\n</content>`;
}
