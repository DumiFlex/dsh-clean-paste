// dsh-clean-paste — host entry.
//
// Registers:
//   - a settings Schema (`Config`) rendered on the Plugins page;
//   - WebServer routes that stage pasted text / images into <workspace>/<saveDir>/,
//     read them back, delete them, and serve the settings. (The client cannot call
//     the host `fs` service directly — it is not @Remote — so a host web route is
//     the documented client->host bridge.)
//   - an `agent/pre-step` hook that, for each staged-file mention in the outgoing
//     user message, appends a short note (lines, size, first 2 lines) — NEVER
//     expanding the full text.
//
// Filesystem notes:
//   - The host process runs in Node, so we use `node:fs/promises` directly.
//     `dsh-fs` (the native fs Service) has no byte-write and rejects binary
//     (PNG) content, so it is unsuitable here; `node:fs/promises` is the
//     documented fallback. The workspace path is absolute (from `workingDirectory`).

import fsnode from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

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
      ]).default('native')),
      saveDir: field(() => Schema.string().default('.dsh/pastes')),
      warnOnSecrets: field(() => Schema.boolean().default(true)),
      cleanupOnSessionDelete: field(() => Schema.boolean().default(false)),
      maxPasteBytes: field(() => Schema.number().default(5 * 1024 * 1024).min(0)),
      debug: field(() => Schema.boolean().default(false)),
    })
  : undefined;

// Cordis hands out a service property only when the plugin declares it in
// `inject`: reading ctx.sessions without it throws
// `cannot get property "sessions" without inject` (seen live on
// GET /dsh-clean-paste/probe). Every ctx.* service read below must be listed.
export const inject = ['workingDirectory', 'webServer', 'sessions'];

export function apply(ctx, config) {
  const workingDirectory = ctx.workingDirectory;
  // webServer.register THROWS on a duplicate exact route. Re-installing this
  // bundle while the previous instance is still loaded (no DSH restart yet)
  // re-runs apply() against the surviving registrations; failing the whole
  // fiber then hides the plugin — and its Schema settings page — behind a
  // "duplicate exact route" diagnostic. Tolerate that one error so the fiber
  // still activates; anything else rethrows.
  const rawWebServer = ctx.webServer;
  const webServer = {
    register: (spec) => {
      try {
        return rawWebServer.register(spec);
      } catch (e) {
        const msg = String((e && e.message) || e);
        if (/duplicate\b[\s\S]*\broute\b/i.test(msg)) return undefined;
        throw e;
      }
    },
  };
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
  // ---- path helpers (declared BEFORE first use: settings() -> normRelDir) ----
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
      imageMode: setting('imageMode', 'native'),
      saveDir: normRelDir(setting('saveDir', '.dsh/pastes')),
      warnOnSecrets: setting('warnOnSecrets', true),
      cleanupOnSessionDelete: setting('cleanupOnSessionDelete', false),
      maxPasteBytes: Math.max(0, Math.trunc(num(setting('maxPasteBytes', 5 * 1024 * 1024), 5 * 1024 * 1024))),
      debug: setting('debug', false),
    };
  }
  const boot = settings();
  // Live reads: .volatile() fields change without a restart, so every route
  // must resolve saveDir / maxPasteBytes per request, never from boot values.
  const sd = () => normRelDir(setting('saveDir', '.dsh/pastes'));
  const mb = () => Math.max(0, Math.trunc(Number(setting('maxPasteBytes', 5 * 1024 * 1024))));
  const noteMarker = '[dsh-clean-paste:';

  // (isAbsPath and relToWorkspace are declared above, before settings():
  //  the module runs settings() at load time, so hoisting is required.)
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
    if (s.length > 80) s = s.slice(0, 80);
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
    if (full.includes('..') || name.includes('/') || name.startsWith('/')) return null;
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

  function workspaceFor(sessionId) {
    const live = liveSession(sessionId);
    const cwd = live && live.header && typeof live.header.cwd === 'string' ? live.header.cwd : '';
    if (cwd) return Promise.resolve(cwd);
    if (live && typeof live === 'object') {
      try {
        const w = workingDirectory.get(live);
        return Promise.resolve(w)
          .then((v) => (typeof v === 'string' && v ? v : defaultDirectory()))
          .catch(() => defaultDirectory());
      } catch {
        /* no projection for this id — fall through to the default */
      }
    }
    return Promise.resolve(defaultDirectory());
  }

  // A paste can arrive for a session the host has not persisted yet (a composer
  // that was only just opened), where neither the live session nor its
  // projection carries a directory. Order: the session's committed cwd, the
  // workspace the client reports for its composer, then the service default.
  async function resolveWorkspace(body) {
    const id = (body && (body.sessionId ?? body.session)) || '';
    const fromSession = await workspaceFor(id);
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

  async function resolveName(workspace, base) {
    const m = base.match(/^(.*?)(\.[A-Za-z0-9]{1,8})$/);
    const stem = m ? m[1] : base;
    const ext = m ? m[2] : '';
    for (let i = 0; i < 1000; i++) {
      const cand = i === 0 ? base : `${stem}-${i}${ext}`;
      const abs = absPath(workspace, sd(), cand);
      if (abs && !(await exists(abs))) return cand;
    }
    return `${stem}-${Date.now()}${ext}`;
  }

  // Ensure <workspace>/.gitignore lists the saveDir line, once, without touching other lines.
  async function ensureGitignore(workspace) {
    if (!workspace) return false;
    const gi = workspace + '/.gitignore';
    const line = sd();
    const has = (content) => content.split('\n').some((l) => l.trim() === line || l.trim() === line + '/');
    try {
      const existing = await fsnode.readFile(gi, 'utf8');
      if (has(existing)) return false;
      const sep = existing === '' || existing.endsWith('\n') ? '' : '\n';
      await fsnode.writeFile(gi, existing + sep + line + '\n', 'utf8');
      return true;
    } catch {
      try {
        await fsnode.writeFile(gi, line + '\n', 'utf8');
        return true;
      } catch {
        return false;
      }
    }
  }

  // ---- HTTP helpers ----
  function readJson(req, limitBytes) {
    const cap = limitBytes ?? 16 * 1024 * 1024;
    return new Promise((resolve, reject) => {
      let data = '';
      req.on('data', (c) => {
        data += c;
        if (data.length > cap) {
          reject(new Error('payload too large'));
          req.destroy();
        }
      });
      req.on('end', () => {
        try {
          resolve(data ? JSON.parse(data) : {});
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
  function lineCount(text) {
    return text.length ? text.split('\n').length : 0;
  }
  function firstNLines(text, n) {
    return text.split('\n').slice(0, n).map((l) => (l.length > 200 ? l.slice(0, 200) + '…' : l));
  }
  function fmtBytes(n) {
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / 1024 / 1024).toFixed(1) + ' MB';
  }
  function byteCount(abs) {
    return fsnode.stat(abs).then((s) => s.size).catch(() => 0);
  }

  // ---- web routes (client -> host bridge) ----
  const disposers = [];

  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/config',
      // `build` is a live-generation marker: the running host caches the
      // linked module, so a value that does not appear here means the file on
      // disk is newer than the code answering requests.
      handler: (_req, res) => send(res, 200, { build: 8, ...settings() }),
    })
  );

  // Diagnostics: which session→workspace strategies resolve for an id. Lets a
  // failing /save be diagnosed with one request instead of a code guess.
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/probe',
      handler: async (req, res) => {
        try {
          const body = await readJson(req);
          const session = body.sessionId ?? body.session ?? '';
          const live = liveSession(session);
          const ws = await resolveWorkspace({ sessionId: session });
          send(res, 200, {
            ok: true,
            sessionsService: typeof ctx.sessions,
            sessionsGet: ctx.sessions && typeof ctx.sessions.get === 'function' ? 'function' : typeof (ctx.sessions && ctx.sessions.get),
            liveFound: !!live,
            liveKeys: live && typeof live === 'object' ? Object.keys(live).slice(0, 24) : null,
            headerCwd: live && live.header && typeof live.header === 'object' ? (live.header.cwd ?? null) : null,
            workspace: ws || null,
          });
        } catch (e) {
          send(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // Save a pasted text file. body: { sessionId, text, name } -> { ok, filename, rel, path, bytes, lines }
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/save',
      handler: async (req, res) => {
        try {
          const body = await readJson(req);
          const text = typeof body.text === 'string' ? body.text : '';
          const bytes = Buffer.byteLength(text);
          if (bytes === 0) return send(res, 400, { ok: false, error: 'empty text' });
          if (bytes > mb()) return send(res, 413, { ok: false, error: 'too-large', maxBytes: mb() });
          const workspace = await resolveWorkspace(body);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const base = normBasename(body.name ?? 'paste-' + Date.now() + '.txt');
          // overwrite: the viewer editing an already staged file writes that same
          // file, so no -2/-3 collision name is resolved on every keystroke.
          const filename = body.overwrite === true ? base : await resolveName(workspace, base);
          const abs = absPath(workspace, sd(), filename);
          if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
          await fsnode.mkdir(abs.slice(0, abs.lastIndexOf('/')), { recursive: true });
          await fsnode.writeFile(abs, text, 'utf8');
          const gitignoreAdded = await ensureGitignore(workspace);
          send(res, 200, {
            ok: true,
            filename,
            rel: sd() + '/' + filename,
            path: abs,
            bytes,
            lines: lineCount(text),
            gitignoreAdded,
          });
        } catch (e) {
          send(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // Save a pasted image (PNG bytes from an offscreen canvas). body: { sessionId, name, mime, dataBase64 }
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/save-image',
      handler: async (req, res) => {
        try {
          const body = await readJson(req);
          const mime = typeof body.mime === 'string' ? body.mime : 'image/png';
          const data = typeof body.dataBase64 === 'string' ? body.dataBase64 : '';
          const bytes = Buffer.from(data, 'base64');
          if (bytes.length === 0) return send(res, 400, { ok: false, error: 'empty image' });
          if (bytes.length > mb()) return send(res, 413, { ok: false, error: 'too-large', maxBytes: mb() });
          const workspace = await resolveWorkspace(body);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const base = normBasename(body.name ?? 'img-' + Date.now() + '.png');
          const filename = await resolveName(workspace, base);
          const abs = absPath(workspace, sd(), filename);
          if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
          await fsnode.mkdir(abs.slice(0, abs.lastIndexOf('/')), { recursive: true });
          await fsnode.writeFile(abs, bytes);
          const gitignoreAdded = await ensureGitignore(workspace);
          send(res, 200, { ok: true, filename, rel: sd() + '/' + filename, path: abs, bytes: bytes.length, mime, gitignoreAdded });
        } catch (e) {
          send(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // Read a staged file back (viewer/editor). query: session, name
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/read',
      handler: async (req, res) => {
        try {
          const url = new URL(req.url, 'http://localhost');
          const session = url.searchParams.get('session') ?? '';
          const name = url.searchParams.get('name') ?? '';
          // `workspace` is reported by the client (the `workspaces` store); it is
          // what makes staging work on the new-session composer, which has no
          // session id to resolve a workspace from.
          const workspace = await resolveWorkspace({ sessionId: session, workspace: url.searchParams.get('workspace') ?? '' });
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const fname = normBasename(name);
          const abs = absPath(workspace, sd(), fname);
          if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
          if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(fname)) {
            const buf = await fsnode.readFile(abs);
            const mime = /\.png$/i.test(fname) ? 'image/png' : /\.jpe?g$/i.test(fname) ? 'image/jpeg' : /\.gif$/i.test(fname) ? 'image/gif' : /\.webp$/i.test(fname) ? 'image/webp' : 'image/bmp';
            return send(res, 200, { ok: true, imageBase64: buf.toString('base64'), mime, bytes: buf.length, path: abs, filename: fname });
          }
          const text = await fsnode.readFile(abs, 'utf8');
          send(res, 200, {
            ok: true,
            text,
            bytes: Buffer.byteLength(text),
            lines: lineCount(text),
            path: abs,
            filename: fname,
          });
        } catch (e) {
          send(res, 404, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // Delete a staged file. body: { session, name }
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/delete',
      handler: async (req, res) => {
        try {
          const body = await readJson(req);
          const session = body.session ?? body.sessionId ?? '';
          const name = body.name ?? '';
          const workspace = await resolveWorkspace({ sessionId: session });
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const abs = absPath(workspace, sd(), normBasename(name));
          if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
          await fsnode.unlink(abs);
          send(res, 200, { ok: true });
        } catch (e) {
          send(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // Rename a staged file. body: { session, name, newName } -> { ok, oldName, filename, rel }
  disposers.push(
    webServer.register({
      kind: 'exact',
      path: '/dsh-clean-paste/rename',
      handler: async (req, res) => {
        try {
          const body = await readJson(req);
          const session = body.session ?? body.sessionId ?? '';
          const oldBase = normBasename(body.name ?? '');
          const newBase = normBasename(body.newName ?? '');
          const workspace = await resolveWorkspace({ sessionId: session });
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          if (!oldBase || !newBase || oldBase === newBase) return send(res, 400, { ok: false, error: 'same or empty name' });
          const oldAbs = absPath(workspace, sd(), oldBase);
          const newAbs = absPath(workspace, sd(), newBase);
          if (!oldAbs || !newAbs) return send(res, 400, { ok: false, error: 'unsafe path' });
          if (await exists(newAbs)) return send(res, 409, { ok: false, error: 'target exists' });
          await fsnode.rename(oldAbs, newAbs);
          send(res, 200, { ok: true, oldName: oldBase, filename: newBase, rel: sd() + '/' + newBase });
        } catch (e) {
          send(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // ---- agent/pre-step: append a short note to each staged-file mention ----
  function noteMentions(text, workspace) {
    if (typeof text !== 'string' || !text || text.includes(noteMarker)) return Promise.resolve(text);
    const re = new RegExp('@' + sd().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[^\s"\u0022]+', 'g');
    const absList = [];
    let m;
    while ((m = re.exec(text))) {
      const abs = absPath(workspace, sd(), m[0].slice(1));
      if (abs) absList.push(abs);
    }
    if (!absList.length) return Promise.resolve(text);
    return Promise.all(
      absList.map(async (abs) => {
        try {
          const st = await fsnode.stat(abs);
          const fileText = await fsnode.readFile(abs, 'utf8');
          const lines = lineCount(fileText);
          const first = firstNLines(fileText, 2);
          const fname = abs.slice(abs.lastIndexOf('/') + 1);
          return `${noteMarker}${fname} ${lines} lines · ${fmtBytes(st.size)}; first: ${first
            .map((l) => JSON.stringify(l))
            .join(' / ')}`;
        } catch {
          return '';
        }
      })
    ).then((notes) => {
      const extra = notes.filter(Boolean).join('\n');
      return extra ? text + '\n' + extra : text;
    });
  }

  function textField(msg) {
    for (const k of ['text', 'content', 'body', 'value', 'message']) {
      if (typeof msg[k] === 'string') return k;
    }
    return null;
  }
  async function noteMessageText(msg, workspace) {
    if (typeof msg === 'string') return noteMentions(msg, workspace);
    if (msg && typeof msg === 'object') {
      const field = textField(msg);
      if (field) {
        const nextText = await noteMentions(msg[field], workspace);
        return { ...msg, [field]: nextText };
      }
    }
    return msg;
  }

  // agent/pre-step: append a short note to each staged-file mention. The async
  // `noteMessageText` is awaited via Promise.all — returning a Promise here
  // without resolving it corrupts the PreStepDecision (the step then fails).
  ctx.on('agent/pre-step', async (payload, next) => {
    const decision = await next();
    if (!decision || !Array.isArray(decision.messages)) return decision;
    try {
      // payload.agent.session is the live session OBJECT (it carries
      // .snapshotEvents / .header.cwd); fall back to whatever id-shaped value
      // the payload exposes. workspaceFor accepts either.
      const agentSession = payload?.agent?.session;
      const session =
        typeof agentSession === 'object' && agentSession !== null
          ? agentSession
          : (payload?.agent?.sessionId ?? payload?.agent?.id ?? '');
      const workspace = await resolveWorkspace({ sessionId: session });
      const messages = await Promise.all(decision.messages.map((msg) => noteMessageText(msg, workspace)));
      return { ...decision, messages };
    } catch {
      return decision; // never break the step; return the original decision
    }
  });

  // cleanup: remove a session's staged files when its session goes away (if enabled).
  // DSH exposes session/created, session/event and session/disposed — there is
  // no `session/deleted` event (checked against the installed plugins).
  // `session/disposed` passes the session object itself; see NOTES.md.
  // Registered unconditionally and read per event, so flipping the switch in the
  // Plugins page takes effect without a restart.
  ctx.on('session/disposed', (session) => {
      if (!setting('cleanupOnSessionDelete', false)) return;
      const id =
        typeof session === 'object' && session !== null
          ? (session.id ?? '')
          : String(session ?? '');
      if (!id) return;
      resolveWorkspace({ sessionId: id })
        .then((workspace) => {
          if (!workspace) return;
          const abs = workspace.replace(/[\\]+$/, '') + '/' + sd();
          return fsnode.rm(abs, { recursive: true, force: true });
        })
        .catch(() => {});
  });

  return () => {
    disposers.forEach((d) => {
      if (typeof d !== 'function') return; // tolerated duplicate route
      try {
        d();
      } catch {
        /* ignore */
      }
    });
  };
}
