// dsh-clean-paste — host entry.
//
// Registers:
//   - a settings Schema (`Config`) rendered on the Plugins page;
//   - WebServer routes that stage pasted text / images into <workspace>/<saveDir>/,
//     read them back, delete them, and serve the settings. (The client cannot call
//     the host `fs` service directly — it is not @Remote — so a host web route is
//     the documented client->host bridge.)
//   - an `agent/pre-step` hook that adds one short context note for the staged
//     files a user message mentions (size, first lines, landmarks);
//   - a `tools/post-execute` hook that returns staged files in small pages when
//     the model reads them. Both live on the pure functions in context.js.
//
// Filesystem notes:
//   - The host process runs in Node, so we use `node:fs/promises` directly.
//     `dsh-fs` (the native fs Service) has no byte-write and rejects binary
//     (PNG) content, so it is unsuitable here; `node:fs/promises` is the
//     documented fallback. The workspace path is absolute (from `workingDirectory`).

import fsnode from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

import { buildNote, capReadValue, describeBrief, describeImage, describeText, lineCount, mentionedNames, releasedReadText, stagedRelative } from './context.js';

const IMAGE_FILE = /\.(png|jpe?g|gif|webp|bmp)$/i;
// Where DSH keeps files the user attached: DSH_HOME/attachments/v1/files/<2>/<sha256>/<name>
const ATTACHED_FILE = /[\\/]attachments[\\/]v1[\\/]files[\\/][0-9a-f]{2}[\\/][0-9a-f]{64}[\\/][^\\/]+$/i;
const MAX_DESCRIBED_BYTES = 20 * 1024 * 1024;
// Rewriting history makes a local server process the prompt again from that point,
// so old reads are only released when enough of them has piled up.
const MIN_RELEASE_TOKENS = 1500;
const OWNERS_FILE = '.owners.json'; // staged file -> session, for cleanup

// schemastery resolution: this bundle is normally installed into a profile as a
// symlink / local link, where its own require anchor does not necessarily carry
// @deepseek-ai/schemastery. Anchor on the running harness bin (which always
// ships it) first, then on this module. Never throw: an absent Config only keeps
// the entry out of the host's settings list, the rest of the plugin keeps working.
function loadSchemastery() {
  const anchors = [];
  const argv1 = typeof process !== 'undefined' && process.argv ? process.argv[1] : undefined;
  if (typeof argv1 === 'string' && argv1 !== '') {
    try { anchors.push(pathToFileURL(argv1).href); } catch { /* unusable argv[1]: skip */ }
  }
  try { anchors.push(import.meta.url); } catch { /* no module url: skip */ }
  for (const anchor of anchors) {
    try {
      const mod = createRequire(anchor)('@deepseek-ai/schemastery');
      if (mod) return mod.default || mod;
    } catch { /* this anchor cannot resolve it: try the next */ }
  }
  return undefined;
}

const Schema = loadSchemastery();

// .volatile() exists only on the entry-model host's schemastery, and 0.1.7+
// projects ONLY volatile fields into editable settings forms — an unmarked
// Config leaves the namespace un served, which the Plugins page reports as
// "The host does not serve these settings right now". Probe before building so
// an older host degrades to a plain Config instead of throwing
// "volatile is not a function" at load time and taking the plugin down.
function supportsVolatile(S) {
  if (!S) return false;
  try { return typeof S.boolean().volatile === 'function'; } catch { return false; }
}
const VOLATILE = supportsVolatile(Schema);
function field(spec) {
  const built = spec();
  return VOLATILE ? built.volatile() : built;
}

export const Config = Schema
  ? Schema.object({
      enableTextToFile: field(() => Schema.boolean().default(true)),
      charThreshold: field(() => Schema.number().default(1500).min(0)),
      lineThreshold: field(() => Schema.number().default(30).min(0)),
      smartAutoNaming: field(() => Schema.boolean().default(true)),
      imageMode: field(() => Schema.union([
        Schema.const('native'), Schema.const('file-always'), Schema.const('file-for-non-vision'),
      ]).default('file-for-non-vision')),
      saveDir: field(() => Schema.string().default('.dsh/pastes')),
      warnOnSecrets: field(() => Schema.boolean().default(true)),
      cleanupOnSessionDelete: field(() => Schema.boolean().default(false)),
      maxPasteBytes: field(() => Schema.number().default(5 * 1024 * 1024).min(0)),
      readPageTokens: field(() => Schema.number().default(2000).min(0)),
      readPageScope: field(() => Schema.union([Schema.const('staged'), Schema.const('all')]).default('staged')),
      releaseOldReads: field(() => Schema.boolean().default(true)),
      debug: field(() => Schema.boolean().default(false)),
    })
  : undefined;

// Cordis hands out a service property only when the plugin declares it in
// `inject`: reading ctx.sessions without it throws
// `cannot get property "sessions" without inject`. Services that may be absent
// (connection, workspaceRegistry) are read through ctx.get(name) instead.
export const inject = ['workingDirectory', 'webServer', 'sessions'];

export function apply(ctx, config) {
  const workingDirectory = ctx.workingDirectory;
  // Raw webServer routes carry no authentication of their own. Without this
  // check any page open in the user's browser could write into the workspace,
  // and anyone on the LAN could read staged pastes. `connection` applies the
  // same Host/Origin/cookie rules DSH uses for /api.
  function rejection(req) {
    const connection = typeof ctx.get === 'function' ? ctx.get('connection') : undefined;
    return connection && typeof connection.requestRejection === 'function' ? connection.requestRejection(req) : undefined;
  }
  function route(path, method, handler) {
    const spec = {
      kind: 'exact',
      path: '/dsh-clean-paste' + path,
      handler: async (req, res) => {
        const denied = rejection(req);
        if (denied !== undefined) return send(res, denied, { ok: false, error: 'not authorized' });
        if (req.method !== method) return send(res, 405, { ok: false, error: 'use ' + method });
        try {
          await handler(req, res);
        } catch (e) {
          send(res, e && e.code === 'ENOENT' ? 404 : 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    };
    // register() THROWS on a duplicate route, which would take the whole plugin
    // (and its settings page) down when an old copy is still loaded.
    const register = () => {
      try {
        return ctx.webServer.register(spec);
      } catch (e) {
        if (!/duplicate\b[\s\S]*\broute\b/i.test(String((e && e.message) || e))) throw e;
        console.warn('[dsh-clean-paste] ' + spec.path + ' is still served by a previous copy of the plugin; restart DSH');
        return () => {};
      }
    };
    ctx.effect(register, 'dsh-clean-paste: ' + path);
  }
  // `.volatile()` fields are ACCESSORS, not values — configuration.md: "a field
  // declared `.volatile()` updates in place and is read with
  // `config.field.get()`". Reading them raw is why GET /config answered `{}` for
  // every field and the client's thresholds became objects. Resolve per read so
  // an edit in the Plugins page takes effect without a restart.
  function setting(name, fallback) {
    const f = config ? config[name] : undefined;
    if (f && typeof f.get === 'function') {
      try {
        const v = f.get();
        return v === undefined || v === null ? fallback : v;
      } catch {
        return fallback;
      }
    }
    return f === undefined || f === null ? fallback : f;
  }
  // ---- path helpers ----
  // An absolute path (Windows drive, UNC or POSIX root) is legal in saveDir: the
  // workspace a paste belongs to is only known at save time, so it is resolved
  // against that workspace there and refused when it falls outside.
  function isAbsPath(s) {
    return /^([A-Za-z]:[\\/]|\\\\|\/)/.test(String(s || ''));
  }
  function relToWorkspace(workspace, abs) {
    const norm = (s) => String(s || '').replace(/\\/g, '/').replace(/\/+$/, '');
    const w = norm(workspace);
    const a = norm(abs);
    if (!w || !a) return null;
    if (a.toLowerCase() === w.toLowerCase()) return '';
    if (!a.toLowerCase().startsWith(w.toLowerCase() + '/')) return null;
    return a.slice(w.length + 1);
  }

  function settings() {
    const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : d; };
    return {
      enableTextToFile: setting('enableTextToFile', true),
      charThreshold: num(setting('charThreshold', 1500), 1500),
      lineThreshold: num(setting('lineThreshold', 30), 30),
      smartAutoNaming: setting('smartAutoNaming', true),
      imageMode: setting('imageMode', 'file-for-non-vision'),
      saveDir: normRelDir(setting('saveDir', '.dsh/pastes')),
      warnOnSecrets: setting('warnOnSecrets', true),
      cleanupOnSessionDelete: setting('cleanupOnSessionDelete', false),
      maxPasteBytes: Math.max(0, Math.trunc(num(setting('maxPasteBytes', 5 * 1024 * 1024), 5 * 1024 * 1024))),
      readPageTokens: pageTokens(),
      readPageScope: setting('readPageScope', 'staged'),
      releaseOldReads: setting('releaseOldReads', true),
      debug: setting('debug', false),
    };
  }
  // Live reads: .volatile() fields change without a restart, so every route
  // must resolve saveDir / maxPasteBytes per request, never from boot values.
  const sd = () => normRelDir(setting('saveDir', '.dsh/pastes'));
  const mb = () => Math.max(0, Math.trunc(Number(setting('maxPasteBytes', 5 * 1024 * 1024))));
  function pageTokens() {
    const n = Number(setting('readPageTokens', 2000));
    return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 2000;
  }

  function normRelDir(dir) {
    const raw = String(dir ?? '').trim();
    if (isAbsPath(raw)) return raw.replace(/\\/g, '/').replace(/\/+$/, '');
    let s = raw.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
    s = s.split('/').filter((p) => p && p !== '.' && p !== '..').join('/');
    if (!s || s.startsWith('/') || s.includes('..')) s = '.dsh/pastes';
    return s;
  }
  function normBasename(name) {
    let s = String(name ?? '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_');
    s = s.replace(/\.{2,}/g, '_').replace(/^[\s._-]+/, '').replace(/[\s._-]+$/, '');
    if (s.length > 80) {
      const ext = (s.match(/\.[A-Za-z0-9]{1,8}$/) || [''])[0]; // keep the type
      s = s.slice(0, 80 - ext.length) + ext;
    }
    if (!s) s = 'paste-' + Date.now() + '.txt';
    return s;
  }
  // absolute path inside the session workspace; null if unsafe.
  function absPath(workspace, rel, name) {
    if (!workspace) return null;
    let r = String(rel || '');
    if (isAbsPath(r)) {
      const rest = relToWorkspace(workspace, r);
      if (rest === null) return null; // outside the workspace
      r = rest;
    }
    const root = String(workspace).replace(/[\\]+$/, '');
    const full = (r ? root + '/' + r + '/' + name : root + '/' + name).replace(/\\/g, '/');
    if (full.split('/').includes('..') || name.includes('/') || name.startsWith('/')) return null;
    return full;
  }

  // Resolve a session id to its workspace root.
  // DSH keys live sessions by id (ctx.sessions.get(id), as dsh-better-sidebar
  // uses them) and exposes the cwd as session.header.cwd (the shape
  // dsh-engram reads via sessionCwdOf). ctx.workingDirectory.get expects an
  // OBJECT that carries .snapshotEvents -- an agent's session -- not an id
  // string; passing a string throws "session.snapshotEvents is not a function".
  // Both routes are tried, in order, and the sync throw is caught.
  function liveSession(sessionId) {
    if (sessionId && typeof sessionId === 'object') return sessionId; // an agent.session / live session
    const id = String(sessionId ?? '').trim();
    if (!id) return null;
    let svc = null;
    try {
      svc = ctx.sessions && typeof ctx.sessions.get === 'function' ? ctx.sessions : null;
    } catch {
      svc = null;
    }
    if (!svc) return null;
    const variants = [id, id.replace(/^session-/, '')];
    for (const v of variants) {
      try {
        const live = svc.get(v);
        if (live && typeof live === 'object') return live;
      } catch {
        /* try the next variant */
      }
    }
    return null;
  }

  // `workingDirectory.get(session)` reads the committed projection state and
  // returns the service's default directory when the session has none. It needs
  // an OBJECT carrying .snapshotEvents, never an id string.
  function defaultDirectory() {
    try {
      const d = workingDirectory && workingDirectory.defaultDirectory;
      return typeof d === 'string' ? d : '';
    } catch {
      return '';
    }
  }

  // '' when the session is unknown, so the caller can try the next source.
  async function workspaceFor(sessionId) {
    const live = liveSession(sessionId);
    if (!live) return '';
    const cwd = live.header && typeof live.header.cwd === 'string' ? live.header.cwd : '';
    if (cwd) return cwd;
    try {
      const dir = await workingDirectory.get(live);
      return typeof dir === 'string' ? dir : '';
    } catch {
      return '';
    }
  }

  // Order: the session's committed cwd, the workspace the client reports for a
  // composer whose session is not live yet, then the service default.
  async function resolveWorkspace(body) {
    const fromSession = await workspaceFor((body && (body.sessionId ?? body.session)) || '');
    if (fromSession) return fromSession;
    const reported = body && typeof body.workspace === 'string' ? body.workspace : '';
    if (reported && isAbsPath(reported) && await exists(reported)) return reported;
    return defaultDirectory();
  }

  async function exists(abs) {
    try {
      await fsnode.stat(abs);
      return true;
    } catch {
      return false;
    }
  }

  // Create the file under the first free name: base, base-2, base-3, … The `wx`
  // flag makes the check and the write one step, so parallel pastes cannot
  // overwrite each other.
  async function writeNew(workspace, base, data) {
    const m = base.match(/^(.*?)(\.[A-Za-z0-9]{1,8})$/);
    const stem = m ? m[1] : base;
    const ext = m ? m[2] : '';
    for (let i = 1; ; i++) {
      const filename = i === 1 ? base : i < 1000 ? `${stem}-${i}${ext}` : `${stem}-${randomUUID()}${ext}`;
      const abs = absPath(workspace, sd(), filename);
      if (!abs) return null;
      try {
        await fsnode.writeFile(abs, data, { flag: 'wx' });
        return { filename, abs };
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
  }

  // Runs one read-modify-write at a time: parallel pastes share these files.
  let fileQueue = Promise.resolve();
  function queued(job) {
    const run = fileQueue.then(job);
    fileQueue = run.catch(() => {});
    return run;
  }

  // Ensure <workspace>/.gitignore lists saveDir, once, without touching other lines.
  async function ensureGitignore(workspace) {
    const dir = isAbsPath(sd()) ? relToWorkspace(workspace, sd()) : sd();
    if (!dir) return false;
    const gi = workspace + '/.gitignore';
    let existing = '';
    try {
      existing = await fsnode.readFile(gi, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') return false; // unreadable is not the same as absent: never overwrite it
    }
    if (existing.split('\n').some((l) => l.trim().replace(/^\/|\/$/g, '') === dir)) return false;
    try {
      await fsnode.writeFile(gi, existing + (existing === '' || existing.endsWith('\n') ? '' : '\n') + dir + '/\n', 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  // ---- which session staged which file (only read by the opt-in cleanup) ----
  const seenWorkspaces = new Set();
  const ownerId = (id) => String(id || '').replace(/^session-/, '');
  async function readOwners(workspace) {
    try {
      const owners = JSON.parse(await fsnode.readFile(absPath(workspace, sd(), OWNERS_FILE), 'utf8'));
      return owners && typeof owners === 'object' ? owners : {};
    } catch {
      return {};
    }
  }
  function updateOwners(workspace, change) {
    return queued(async () => {
      const owners = await readOwners(workspace);
      await change(owners);
      await fsnode.writeFile(absPath(workspace, sd(), OWNERS_FILE), JSON.stringify(owners), 'utf8');
    }).catch(() => {});
  }

  // Shared by text and image pastes.
  async function stage(body, base, data) {
    const workspace = await resolveWorkspace(body);
    if (!workspace) return { code: 500, error: 'no workspace' };
    const probe = absPath(workspace, sd(), base);
    if (!probe) return { code: 400, error: 'save folder is outside the workspace' };
    await fsnode.mkdir(probe.slice(0, probe.lastIndexOf('/')), { recursive: true });
    const file = await writeNew(workspace, base, data);
    if (!file) return { code: 400, error: 'unsafe path' };
    seenWorkspaces.add(workspace);
    await updateOwners(workspace, (owners) => { owners[file.filename] = ownerId(body.sessionId ?? body.session); });
    const gitignoreAdded = await queued(() => ensureGitignore(workspace));
    return { filename: file.filename, rel: sd() + '/' + file.filename, path: file.abs, gitignoreAdded };
  }

  // ---- HTTP helpers ----
  function readJson(req) {
    // Room for base64 / JSON escaping on top of the largest accepted paste.
    const cap = Math.max(16 * 1024 * 1024, mb() * 2 + 1024 * 1024);
    return new Promise((resolve, reject) => {
      const chunks = []; // joined as bytes: a character may span two chunks
      let size = 0;
      req.on('data', (c) => {
        size += c.length;
        if (size > cap) {
          reject(new Error('payload too large'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        try {
          resolve(size ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
        } catch (e) {
          reject(e);
        }
      });
      req.on('error', reject);
    });
  }
  function send(res, code, obj) {
    const body = JSON.stringify(obj);
    res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
    res.end(body);
  }

  // ---- web routes (client -> host bridge) ----

  // `build` tells which copy of this file is live: the host caches the module
  // until DSH restarts, so an old number means the restart is still pending.
  route('/config', 'GET', (_req, res) => send(res, 200, { build: 11, ...settings() }));

  // Can the session's model see images? DSH models declare `inputModalities`;
  // DSH itself refuses an image prompt on the same field. null = not declared.
  async function canViewImages(selection) {
    try {
      if (!selection) return null;
      const info = await ctx.get('llm').resolveModelInfo(selection.provider, selection.model);
      return Array.isArray(info?.inputModalities) ? info.inputModalities.includes('image') : null;
    } catch {
      return null;
    }
  }
  function sessionModel(sessionId) {
    const agents = ctx.get('agents');
    const id = String(sessionId || '');
    for (const v of [id, id.replace(/^session-/, ''), 'session-' + id]) {
      const selection = v && agents?.get?.(v)?.model?.current?.();
      if (selection) return selection;
    }
    return ctx.get('agentDefaultModel')?.currentSelection?.();
  }
  // query: session
  route('/vision', 'GET', async (req, res) => {
    const selection = sessionModel(new URL(req.url, 'http://localhost').searchParams.get('session'));
    send(res, 200, { ok: true, image: await canViewImages(selection), model: selection?.model ?? null });
  });

  // Save pasted text. body: { sessionId, text, name, overwrite? }
  route('/save', 'POST', async (req, res) => {
    const body = await readJson(req);
    const text = typeof body.text === 'string' ? body.text : '';
    const bytes = Buffer.byteLength(text);
    const base = normBasename(body.name);
    if (bytes > mb()) return send(res, 413, { ok: false, error: 'too-large', maxBytes: mb() });
    if (body.overwrite === true) {
      // The viewer saving a file it already has open (which may become empty).
      const workspace = await resolveWorkspace(body);
      const abs = absPath(workspace, sd(), base);
      if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
      await fsnode.mkdir(abs.slice(0, abs.lastIndexOf('/')), { recursive: true });
      await fsnode.writeFile(abs, text, 'utf8');
      const id = ownerId(body.sessionId); // undo restores a deleted file through here
      if ((await readOwners(workspace))[base] !== id) await updateOwners(workspace, (owners) => { owners[base] = id; });
      return send(res, 200, { ok: true, filename: base, rel: sd() + '/' + base, path: abs, bytes, lines: lineCount(text) });
    }
    if (bytes === 0) return send(res, 400, { ok: false, error: 'empty text' });
    const { code, error, ...file } = await stage(body, base, text);
    if (error) return send(res, code, { ok: false, error });
    send(res, 200, { ok: true, ...file, bytes, lines: lineCount(text) });
  });

  // Save a pasted image. body: { sessionId, name, mime, dataBase64 }
  route('/save-image', 'POST', async (req, res) => {
    const body = await readJson(req);
    const mime = typeof body.mime === 'string' ? body.mime : 'image/png';
    const bytes = Buffer.from(typeof body.dataBase64 === 'string' ? body.dataBase64 : '', 'base64');
    if (bytes.length === 0) return send(res, 400, { ok: false, error: 'empty image' });
    if (bytes.length > mb()) return send(res, 413, { ok: false, error: 'too-large', maxBytes: mb() });
    const { code, error, ...file } = await stage(body, normBasename(body.name ?? 'img-' + Date.now() + '.png'), bytes);
    if (error) return send(res, code, { ok: false, error });
    send(res, 200, { ok: true, ...file, bytes: bytes.length, mime });
  });

  // Read a staged file back. query: session, name, workspace
  route('/read', 'GET', async (req, res) => {
    const query = new URL(req.url, 'http://localhost').searchParams;
    const workspace = await resolveWorkspace({ sessionId: query.get('session') ?? '', workspace: query.get('workspace') ?? '' });
    const filename = normBasename(query.get('name') ?? '');
    const abs = absPath(workspace, sd(), filename);
    if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
    const buf = await fsnode.readFile(abs);
    if (IMAGE_FILE.test(filename)) {
      const ext = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase();
      return send(res, 200, { ok: true, imageBase64: buf.toString('base64'), mime: 'image/' + (ext === 'jpg' ? 'jpeg' : ext), bytes: buf.length, path: abs, filename });
    }
    const text = buf.toString('utf8');
    send(res, 200, { ok: true, text, bytes: buf.length, lines: lineCount(text), path: abs, filename });
  });

  // Delete a staged file. body: { session, name }
  route('/delete', 'POST', async (req, res) => {
    const body = await readJson(req);
    const workspace = await resolveWorkspace(body);
    const name = normBasename(body.name);
    const abs = absPath(workspace, sd(), name);
    if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
    await fsnode.unlink(abs);
    await updateOwners(workspace, (owners) => { delete owners[name]; });
    send(res, 200, { ok: true });
  });

  // Rename a staged file. body: { session, name, newName }
  route('/rename', 'POST', async (req, res) => {
    const body = await readJson(req);
    const oldName = normBasename(body.name);
    const newName = normBasename(body.newName);
    const workspace = await resolveWorkspace(body);
    const from = absPath(workspace, sd(), oldName);
    const to = absPath(workspace, sd(), newName);
    if (!from || !to) return send(res, 400, { ok: false, error: 'unsafe path' });
    if (oldName === newName) return send(res, 400, { ok: false, error: 'same name' });
    const caseOnly = oldName.toLowerCase() === newName.toLowerCase();
    if (!caseOnly && await exists(to)) return send(res, 409, { ok: false, error: 'target exists' });
    await fsnode.rename(from, to);
    await updateOwners(workspace, (owners) => { owners[newName] = owners[oldName] ?? ''; delete owners[oldName]; });
    send(res, 200, { ok: true, oldName, filename: newName, rel: sd() + '/' + newName });
  });

  // ---- agent/pre-step: describe the files of a user message ----
  // Two sources: pastes staged here (an @ mention) and large text files attached
  // through DSH (a `file` block, which DSH itself turns into "read that path").
  // The note is a separate message with a `notice` source, so the user's own
  // bubble stays exactly as typed and DSH shows the note as a collapsed row.
  async function pasteEntry(workspace, name, selection) {
    const abs = absPath(workspace, sd(), name);
    if (!abs) return null;
    const buf = await fsnode.readFile(abs);
    const rel = sd() + '/' + name;
    if (IMAGE_FILE.test(name)) {
      const text = describeImage(rel, buf.length, await canViewImages(selection));
      return { name, full: () => text, brief: () => text };
    }
    const text = buf.toString('utf8');
    return { name, full: () => describeText(rel, text, buf.length), brief: () => describeBrief(rel, text, buf.length) };
  }
  async function attachedEntry(ref) {
    const abs = ctx.get('attachments')?.fileHostPath?.(ref);
    if (!abs || (await fsnode.stat(abs)).size > MAX_DESCRIBED_BYTES) return null;
    const buf = await fsnode.readFile(abs);
    if (buf.subarray(0, 8192).includes(0)) return null; // not text
    const text = buf.toString('utf8');
    const { charThreshold, lineThreshold } = settings();
    if (text.length <= charThreshold && lineCount(text) <= lineThreshold) return null;
    return { name: ref.name, full: () => describeText(ref.name, text, buf.length), brief: () => describeBrief(ref.name, text, buf.length) };
  }
  async function noteFor(messages, workspace, selection) {
    const jobs = new Map(); // one entry per file, in the order they appear
    for (const msg of messages) {
      if (!msg || !msg.source || msg.source.kind !== 'user' || !Array.isArray(msg.content)) continue;
      for (const block of msg.content) {
        if (block?.type === 'text') {
          for (const n of mentionedNames(block.text, sd())) jobs.set('@' + n, () => pasteEntry(workspace, n, selection));
        } else if (block?.type === 'file' && block.attachment) {
          jobs.set(String(block.attachment.attachmentId) + block.attachment.name, () => attachedEntry(block.attachment));
        }
      }
    }
    // A file that is gone gets no entry: the model sees the usual not-found error.
    const files = (await Promise.all([...jobs.values()].map((job) => job().catch(() => null)))).filter(Boolean);
    if (!files.length) return null;
    const summary = 'Kept out of context: ' + files.map((f) => f.name).join(', ');
    return {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: buildNote(files, pageTokens()) }],
      source: { kind: 'dsh-clean-paste', form: 'notice', summary: summary.length > 120 ? summary.slice(0, 119) + '…' : summary },
    };
  }

  // ---- release reads the conversation has moved past ----
  // Same protocol as DSH's own tool-result pruner: a price event, then a
  // replacement that cites the original. The log keeps the original; only what
  // the model is sent gets shorter. Reads of the previous turn stay, because the
  // next question is often about them.
  async function releaseOldReads(session, turn) {
    const meter = ctx.get('tokenMeter');
    if (!meter || !Number.isInteger(turn) || !session?.surface || typeof session.eventAt !== 'function') return;
    const workspace = await resolveWorkspace({ sessionId: session });
    const old = [];
    let tokens = 0;
    for (const seq of [...session.surface.nodes]) {
      const event = session.eventAt(seq);
      if (event?.type !== 'tool/result' || !(event.data.turn < turn - 1) || !event.data.meta?.path) continue;
      const original = session.deriveEventMessage(event);
      const block = original.content.length === 1 ? original.content[0] : null;
      if (original.isError || block?.type !== 'text' || !block.text.startsWith('<path>')) continue;
      const text = releasedReadText(event.data.meta, block.text);
      if (!text || text.length >= block.text.length || !(await isPaged(workspace, event.data.meta.path))) continue;
      const price = meter.estimateMessage(original);
      tokens += price;
      old.push({ seq, event, price, message: { ...original, content: [{ ...block, text }] } });
    }
    if (tokens < MIN_RELEASE_TOKENS) return;
    for (const { seq, event, price, message } of old) {
      session.append('compaction/prune', { shadowedRange: { start: seq, end: seq }, shadowedSeqs: [seq], shadowedTokenCount: price });
      session.append('tool/result', { ...event.data, message }, { surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq] });
    }
    if (setting('debug', false)) console.log(`[dsh-clean-paste] released ${old.length} old read(s), ~${tokens} tokens`);
  }

  ctx.on('agent/pre-step', async (payload, next) => {
    // Before next(), so DSH's own compaction already sees the smaller history.
    if (setting('releaseOldReads', true) && payload?.messages?.some((m) => m?.source?.kind === 'user')) {
      try {
        await releaseOldReads(payload.agent?.session, payload.turn);
      } catch (e) {
        console.warn('[dsh-clean-paste] could not release old reads: ' + ((e && e.message) || e));
      }
    }
    const decision = await next();
    if (!decision || !Array.isArray(decision.messages) || !decision.messages.length) return decision;
    try {
      const workspace = await resolveWorkspace({ sessionId: payload?.agent?.session });
      const note = await noteFor(decision.messages, workspace, payload?.modelSelection);
      return note ? { ...decision, messages: [...decision.messages, note] } : decision;
    } catch (e) {
      console.warn('[dsh-clean-paste] could not describe the files: ' + ((e && e.message) || e));
      return decision; // never break the step
    }
  });

  // ---- tools/post-execute: hand staged files out in pages ----
  async function isPaged(workspace, file) {
    if (setting('readPageScope', 'staged') === 'all' || ATTACHED_FILE.test(file)) return true;
    if (stagedRelative(workspace, sd(), file) !== null) return true;
    try {
      // `read` reports canonical paths; the workspace may be reached by a link.
      return stagedRelative(await fsnode.realpath(workspace), sd(), file) !== null;
    } catch {
      return false;
    }
  }
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    try {
      // A nested call feeds a script, not the context, and must stay complete.
      if (exec.name !== 'read' || exec.parent !== undefined || result.isError || decision.kind !== 'accept') return decision;
      if (decision.content !== undefined || decision.value !== undefined) return decision; // another policy already replaced it
      const value = capReadValue(result.value, pageTokens());
      if (!value) return decision;
      const workspace = await resolveWorkspace({ sessionId: exec.agent?.session });
      return await isPaged(workspace, value.path) ? { ...decision, value } : decision;
    } catch (e) {
      console.warn('[dsh-clean-paste] could not page a read: ' + ((e && e.message) || e));
      return decision;
    }
  });

  // ---- opt-in cleanup when a session is archived ----
  // DSH never deletes a session; archiving is the closest event.
  // `session/disposed` is NOT it: that also fires when DSH unloads an idle
  // session or shuts down. Only files this session staged are removed.
  ctx.on('workspace/session-archived', async ({ sessionId }) => {
    if (!setting('cleanupOnSessionDelete', false)) return;
    const id = ownerId(sessionId);
    if (!id) return;
    const candidates = new Set(seenWorkspaces);
    candidates.add(await resolveWorkspace({ sessionId }));
    try {
      for (const w of ctx.get('workspaceRegistry')?.list?.() ?? []) candidates.add(w.path);
    } catch {
      /* registry not available: the known workspaces are enough */
    }
    for (const workspace of candidates) {
      if (!workspace || !(await exists(absPath(workspace, sd(), OWNERS_FILE)))) continue;
      await updateOwners(workspace, async (owners) => {
        for (const name of Object.keys(owners)) {
          if (owners[name] !== id) continue;
          const abs = absPath(workspace, sd(), normBasename(name));
          if (abs) await fsnode.unlink(abs).catch(() => {});
          delete owners[name];
        }
      });
    }
  });
}
