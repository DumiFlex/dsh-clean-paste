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
import z from '@deepseek-ai/schemastery';

export const Config = z.object({
  enableTextToFile: z.boolean().default(true),
  charThreshold: z.number().default(1500).min(0),
  lineThreshold: z.number().default(30).min(0),
  smartAutoNaming: z.boolean().default(true),
  imageMode: z.union([z.const('native'), z.const('file-always'), z.const('file-for-non-vision')]).default('native'),
  saveDir: z.string().default('.dsh/pastes'),
  warnOnSecrets: z.boolean().default(true),
  cleanupOnSessionDelete: z.boolean().default(false),
  maxPasteBytes: z.number().default(5 * 1024 * 1024).min(0),
  debug: z.boolean().default(false),
});

export const inject = ['workingDirectory', 'webServer'];

export function apply(ctx, config) {
  const workingDirectory = ctx.workingDirectory;
  const webServer = ctx.webServer;
  const settings = config ?? {};

  const saveDir = normRelDir(settings.saveDir ?? '.dsh/pastes');
  const maxBytes = Math.max(0, Math.trunc(Number(settings.maxPasteBytes ?? 5 * 1024 * 1024)));
  const noteMarker = '[dsh-clean-paste:';

  // ---- path helpers ----
  function normRelDir(dir) {
    let s = String(dir ?? '').replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/+$/, '');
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
    const full = (workspace.replace(/[\\]+$/, '') + '/' + rel + '/' + name).replace(/\\/g, '/');
    if (full.includes('..') || name.includes('/') || name.startsWith('/')) return null;
    return full;
  }

  function workspaceFor(sessionId) {
    const id = sessionId ?? '';
    return Promise.resolve(workingDirectory.get(id))
      .then((w) => (typeof w === 'string' ? w : ''))
      .catch(() => '');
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
      const abs = absPath(workspace, saveDir, cand);
      if (abs && !(await exists(abs))) return cand;
    }
    return `${stem}-${Date.now()}${ext}`;
  }

  // Ensure <workspace>/.gitignore lists the saveDir line, once, without touching other lines.
  async function ensureGitignore(workspace) {
    if (!workspace) return false;
    const gi = workspace + '/.gitignore';
    const line = saveDir;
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
      handler: (_req, res) => send(res, 200, { saveDir, maxBytes, ...settings }),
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
          if (bytes > maxBytes) return send(res, 413, { ok: false, error: 'too-large', maxBytes });
          const workspace = await workspaceFor(body.sessionId);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const base = normBasename(body.name ?? 'paste-' + Date.now() + '.txt');
          const filename = await resolveName(workspace, base);
          const abs = absPath(workspace, saveDir, filename);
          if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
          await fsnode.mkdir(abs.slice(0, abs.lastIndexOf('/')), { recursive: true });
          await fsnode.writeFile(abs, text, 'utf8');
          const gitignoreAdded = await ensureGitignore(workspace);
          send(res, 200, {
            ok: true,
            filename,
            rel: saveDir + '/' + filename,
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
          if (bytes.length > maxBytes) return send(res, 413, { ok: false, error: 'too-large', maxBytes });
          const workspace = await workspaceFor(body.sessionId);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const base = normBasename(body.name ?? 'img-' + Date.now() + '.png');
          const filename = await resolveName(workspace, base);
          const abs = absPath(workspace, saveDir, filename);
          if (!abs) return send(res, 400, { ok: false, error: 'unsafe path' });
          await fsnode.mkdir(abs.slice(0, abs.lastIndexOf('/')), { recursive: true });
          await fsnode.writeFile(abs, bytes);
          const gitignoreAdded = await ensureGitignore(workspace);
          send(res, 200, { ok: true, filename, rel: saveDir + '/' + filename, path: abs, bytes: bytes.length, mime, gitignoreAdded });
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
          const workspace = await workspaceFor(session);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const fname = normBasename(name);
          const abs = absPath(workspace, saveDir, fname);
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
          const workspace = await workspaceFor(session);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          const abs = absPath(workspace, saveDir, normBasename(name));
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
          const workspace = await workspaceFor(session);
          if (!workspace) return send(res, 500, { ok: false, error: 'no workspace' });
          if (!oldBase || !newBase || oldBase === newBase) return send(res, 400, { ok: false, error: 'same or empty name' });
          const oldAbs = absPath(workspace, saveDir, oldBase);
          const newAbs = absPath(workspace, saveDir, newBase);
          if (!oldAbs || !newAbs) return send(res, 400, { ok: false, error: 'unsafe path' });
          if (await exists(newAbs)) return send(res, 409, { ok: false, error: 'target exists' });
          await fsnode.rename(oldAbs, newAbs);
          send(res, 200, { ok: true, oldName: oldBase, filename: newBase, rel: saveDir + '/' + newBase });
        } catch (e) {
          send(res, 500, { ok: false, error: String((e && e.message) || e) });
        }
      },
    })
  );

  // ---- agent/pre-step: append a short note to each staged-file mention ----
  function noteMentions(text, workspace) {
    if (typeof text !== 'string' || !text || text.includes(noteMarker)) return Promise.resolve(text);
    const re = new RegExp('@' + saveDir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/[^\s"\u0022]+', 'g');
    const absList = [];
    let m;
    while ((m = re.exec(text))) {
      const abs = absPath(workspace, saveDir, m[0].slice(1));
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
      const session = payload?.agent?.sessionId ?? payload?.agent?.id ?? '';
      let workspace = '';
      try {
        const w = await workingDirectory.get(session);
        if (typeof w === 'string') workspace = w;
      } catch {}
      const messages = await Promise.all(decision.messages.map((msg) => noteMessageText(msg, workspace)));
      return { ...decision, messages };
    } catch {
      return decision; // never break the step; return the original decision
    }
  });

  // cleanup: remove a session's staged files when its session is deleted (if enabled).
  if (settings.cleanupOnSessionDelete) {
    ctx.on('session/deleted', (payload) => {
      const id = payload?.session?.id ?? payload?.sessionId ?? '';
      if (!id) return;
      Promise.resolve(workingDirectory.get(id))
        .then((w) => (typeof w === 'string' ? w : ''))
        .catch(() => '')
        .then((workspace) => {
          if (!workspace) return;
          const abs = workspace.replace(/[\\]+$/, '') + '/' + saveDir;
          return fsnode.rm(abs, { recursive: true, force: true });
        })
        .catch(() => {});
    });
  }

  return () => {
    disposers.forEach((d) => {
      try {
        d();
      } catch {
        /* ignore */
      }
    });
  };
}
