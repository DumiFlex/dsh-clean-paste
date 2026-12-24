// Host-side tests against a stub Cordis context. Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { apply } from '../index.js';

async function boot(config = {}, opts = {}) {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), 'dcp-ws-'));
  const fallback = await fs.mkdtemp(path.join(os.tmpdir(), 'dcp-default-'));
  const routes = {}, events = {}, sessions = new Map([['a', { id: 'a', header: { cwd: ws } }]]);
  const ctx = {
    workingDirectory: { defaultDirectory: fallback, get: () => ws },
    sessions: { get: (id) => sessions.get(id) },
    webServer: { register: (r) => { routes[r.path] = r.handler; return () => { delete routes[r.path]; }; } },
    get: (name) => (opts.services || {})[name] ?? (name === 'connection' ? opts.connection : undefined),
    on: (name, fn) => { events[name] = fn; },
    effect: (fn) => fn(),
  };
  apply(ctx, config);
  const raw = (route, buf, { method = 'POST', splitAt } = {}) => new Promise((resolve) => {
    const req = new EventEmitter();
    Object.assign(req, { method, url: route, headers: {}, destroy() {} });
    const res = { writeHead(code) { this.code = code; }, end(body) { resolve({ code: this.code, ...(body ? JSON.parse(body) : {}) }); } };
    routes['/dsh-clean-paste' + route.split('?')[0]](req, res);
    setImmediate(() => {
      if (splitAt) { req.emit('data', buf.subarray(0, splitAt)); req.emit('data', buf.subarray(splitAt)); } else if (buf) req.emit('data', buf);
      req.emit('end');
    });
  });
  const post = (route, body, o) => raw(route, Buffer.from(JSON.stringify(body)), o);
  const step = async (messages, modelSelection) => (await events['agent/pre-step']({ agent: { session: sessions.get('a') }, modelSelection }, async () => ({ kind: 'enter', messages }))).messages;
  const read = async (file, lines, extra = {}) => events['tools/post-execute'](
    { name: 'read', arguments: { file_path: file }, agent: { session: sessions.get('a') }, ...extra },
    { isError: false, value: { path: file, offset: 1, totalLines: lines.length, lines: lines.map((text, i) => ({ number: i + 1, text })) }, content: [] },
    async () => ({ kind: 'accept' }));
  return { ws, fallback, routes, events, post, raw, step, read, dir: path.join(ws, '.dsh', 'pastes') };
}
const user = (text) => ({ id: 'm1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] });

test('a staged mention in a block-content message gets a bounded context note', async () => {
  const t = await boot();
  const text = Array.from({ length: 500 }, (_, i) => (i === 300 ? 'ERROR disk full' : `line ${i + 1}`)).join('\n');
  const saved = await t.post('/save', { sessionId: 'a', text, name: 'sys log.txt' });
  const out = await t.step([user(`why? @"${saved.rel}"`)]);
  assert.equal(out.length, 2);
  assert.equal(out[0].content[0].text, `why? @"${saved.rel}"`, 'the user message is untouched');
  const note = out[1];
  assert.equal(note.role, 'user');
  assert.equal(note.source.form, 'notice');
  const body = note.content[0].text;
  assert.match(body, /500 lines/);
  assert.match(body, /301: ERROR disk full/);
  assert.match(body, /grep/);
  assert.ok(!body.includes('line 250'), 'never the payload');
  assert.ok(body.length < 2000, 'bounded: ' + body.length);
});

test('messages without a staged mention, or from other sources, get no note', async () => {
  const t = await boot();
  await t.post('/save', { sessionId: 'a', text: 'x\ny', name: 'a.txt' });
  assert.equal((await t.step([user('hello @src/a.txt and @.dsh/pastes/missing.txt')])).length, 1);
  const injected = { ...user('@.dsh/pastes/a.txt'), source: { kind: 'skill-invocation' } };
  assert.equal((await t.step([injected])).length, 1);
});

test('trailing punctuation does not hide a mention, and duplicates give one entry', async () => {
  const t = await boot();
  await t.post('/save', { sessionId: 'a', text: 'x\ny', name: 'a.txt' });
  const out = await t.step([user('see @.dsh/pastes/a.txt, then (@.dsh/pastes/a.txt).')]);
  assert.equal(out.length, 2);
  assert.equal(out[1].content[0].text.match(/a\.txt —/g).length, 1);
});

test('reads of staged files are paged; other reads are not', async () => {
  const t = await boot({ readPageTokens: 200 });
  const lines = Array.from({ length: 400 }, (_, i) => `row ${i} ` + 'x'.repeat(40));
  const s = await t.post('/save', { sessionId: 'a', text: lines.join('\n'), name: 'b.txt' });
  const d = await t.read(s.path, lines);
  assert.ok(d.value.lines.length > 5 && d.value.lines.length < 30, String(d.value.lines.length));
  assert.equal(d.value.totalLines, 400);
  assert.deepEqual(await t.read(path.join(t.ws, 'src.txt'), lines), { kind: 'accept' });
  assert.deepEqual(await t.read(s.path, lines, { parent: {} }), { kind: 'accept' }, 'nested script reads stay whole');
  const off = await boot({ readPageTokens: 0 });
  assert.deepEqual(await off.read(path.join(off.dir, 'b.txt'), lines), { kind: 'accept' });
});

test('Windows paths match regardless of separators and drive case', async () => {
  const { stagedRelative } = await import('../context.js');
  assert.equal(stagedRelative('D:\\Work\\Proj', '.dsh/pastes', 'd:\\work\\proj\\.dsh\\pastes\\a.txt'), 'a.txt');
  assert.equal(stagedRelative('D:\\Work\\Proj', '.dsh/pastes', 'D:\\Work\\Proj\\.dsh\\pastes2\\a.txt'), null);
});

test('multi-byte characters survive chunk boundaries', async () => {
  const t = await boot();
  const buf = Buffer.from(JSON.stringify({ sessionId: 'a', text: 'Привет șț 你好', name: 'u.txt' }));
  await t.raw('/save', buf, { splitAt: buf.indexOf(Buffer.from('П')) + 1 });
  assert.equal(await fs.readFile(path.join(t.dir, 'u.txt'), 'utf8'), 'Привет șț 你好');
});

test('duplicate names resolve to -2, -3, also when saved concurrently', async () => {
  const t = await boot();
  const r = await Promise.all([1, 2, 3].map((n) => t.post('/save', { sessionId: 'a', text: 't' + n, name: 'n.txt' })));
  assert.deepEqual(r.map((x) => x.filename).sort(), ['n-2.txt', 'n-3.txt', 'n.txt']);
});

test('an unknown session uses the workspace the client reports, for save and delete', async () => {
  const t = await boot();
  const s = await t.post('/save', { sessionId: 'new', workspace: t.ws, text: 'x', name: 'h.txt' });
  assert.ok(s.path.startsWith(t.ws.replace(/\\/g, '/')), s.path);
  assert.equal((await t.post('/delete', { session: 'new', workspace: t.ws, name: 'h.txt' })).ok, true);
});

test('.gitignore gets one relative line and is never overwritten on a read error', async () => {
  const t = await boot();
  await fs.writeFile(path.join(t.ws, '.gitignore'), 'node_modules');
  await t.post('/save', { sessionId: 'a', text: 'x', name: '1.txt' });
  await t.post('/save', { sessionId: 'a', text: 'x', name: '2.txt' });
  assert.equal(await fs.readFile(path.join(t.ws, '.gitignore'), 'utf8'), 'node_modules\n.dsh/pastes/\n');
  const u = await boot();
  await fs.mkdir(path.join(u.ws, '.gitignore')); // unreadable as a file
  assert.equal((await u.post('/save', { sessionId: 'a', text: 'x', name: '1.txt' })).ok, true);
  const abs = await boot();
  const c = await boot({ saveDir: abs.ws + '/keep' });
  assert.equal((await c.post('/save', { sessionId: 'a', text: 'x', name: '1.txt' })).ok, false, 'outside the workspace is refused');
});

test('cleanup removes only the archived session\'s own files, and never on dispose', async () => {
  const t = await boot({ cleanupOnSessionDelete: true });
  await t.post('/save', { sessionId: 'session-a', text: 'x', name: 'mine.txt' });
  await t.post('/save', { sessionId: 'a', text: 'x', name: 'undone.txt', overwrite: true });
  await t.post('/save', { sessionId: 'b', workspace: t.ws, text: 'x', name: 'theirs.txt' });
  assert.equal(t.events['session/disposed'], undefined);
  await t.events['workspace/session-archived']({ sessionId: 'a' });
  assert.deepEqual((await fs.readdir(t.dir)).filter((n) => !n.startsWith('.')), ['theirs.txt']);
});

test('routes apply the host\'s own browser authentication', async () => {
  const t = await boot({}, { connection: { requestRejection: () => 401 } });
  assert.equal((await t.post('/save', { sessionId: 'a', text: 'x', name: 'x.txt' })).code, 401);
  await assert.rejects(fs.stat(path.join(t.dir, 'x.txt')));
  const ok = await boot({}, { connection: { requestRejection: () => undefined } });
  assert.equal((await ok.post('/save', { sessionId: 'a', text: 'x', name: 'x.txt' })).ok, true);
  assert.equal((await ok.raw('/save', null, { method: 'GET' })).code, 405);
});

const LLM = { resolveModelInfo: async (_p, model) => ({ eyes: { inputModalities: ['text', 'image'] }, blind: { inputModalities: ['text'] }, unknown: {} })[model] };

test('/vision reports what the session\'s model declares, and null when it does not say', async () => {
  for (const [model, image] of [['eyes', true], ['blind', false], ['unknown', null], ['missing', null]]) {
    const t = await boot({}, { services: { llm: LLM, agents: { get: (id) => (id === 'a' ? { model: { current: () => ({ provider: 'p', model }) } } : undefined) } } });
    assert.equal((await t.raw('/vision?session=session-a', null, { method: 'GET' })).image, image, model);
  }
  const t = await boot({}, { services: { llm: LLM, agentDefaultModel: { currentSelection: () => ({ provider: 'p', model: 'blind' }) } } });
  assert.equal((await t.raw('/vision?session=new', null, { method: 'GET' })).image, false, 'default model for a new session');
});

test('an image note matches what the model can do', async () => {
  const t = await boot({}, { services: { llm: LLM } });
  await fs.mkdir(t.dir, { recursive: true });
  await fs.writeFile(path.join(t.dir, 'i.png'), 'x');
  const text = async (model) => (await t.step([user('@.dsh/pastes/i.png')], { provider: 'p', model }))[1].content[0].text;
  assert.match(await text('eyes'), /read_image/);
  assert.match(await text('blind'), /cannot view images/);
});

test('large files attached through DSH get a note and paged reads; small and binary ones do not', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'dcp-att-'));
  const sha = 'ab' + 'c'.repeat(62);
  const at = (name) => path.join(root, 'attachments', 'v1', 'files', 'ab', sha, name);
  await fs.mkdir(path.dirname(at('x')), { recursive: true });
  const lines = Array.from({ length: 400 }, (_, i) => `row ${i} ` + 'x'.repeat(40));
  await fs.writeFile(at('big.log'), lines.join('\n'));
  await fs.writeFile(at('small.txt'), 'hi');
  await fs.writeFile(at('app.bin'), Buffer.concat([Buffer.from([0, 1, 2]), Buffer.alloc(9000, 65)]));
  const t = await boot({ readPageTokens: 200 }, { services: { attachments: { fileHostPath: (ref) => at(ref.name) } } });
  const file = (name) => ({ type: 'file', attachment: { attachmentId: 'sha256:' + sha, name, bytes: 1 } });
  const out = await t.step([{ ...user('look'), content: [{ type: 'text', text: 'look' }, file('big.log'), file('small.txt'), file('app.bin')] }]);
  assert.match(out[1].content[0].text, /big\.log — 400 lines/);
  assert.ok(!/small\.txt|app\.bin/.test(out[1].content[0].text));
  assert.ok((await t.read(at('big.log'), lines)).value.lines.length < 30);
});

test('"every file" scope pages ordinary reads too', async () => {
  const lines = Array.from({ length: 400 }, (_, i) => `row ${i} ` + 'x'.repeat(40));
  const t = await boot({ readPageTokens: 200, readPageScope: 'all' });
  assert.ok((await t.read(path.join(t.ws, 'src.txt'), lines)).value.lines.length < 30);
});

test('a repetitive log is summarised by pattern, with its unusual lines', async () => {
  const { describeText } = await import('../context.js');
  const log = Array.from({ length: 1000 }, (_, i) => (i === 700 ? 'connection to db-7 dropped' : `10:${i} INFO job ${i} ok`)).join('\n');
  const d = describeText('a.log', log, log.length);
  assert.match(d, /999× #:# INFO job # ok/);
  assert.match(d, /701: connection to db-7 dropped/);
  const prose = Array.from({ length: 80 }, (_, i) => 'word '.repeat(i + 1)).join('\n');
  assert.ok(!/×/.test(describeText('p.txt', prose, 1)));
});

test('many files stay within the note budget', async () => {
  const { estimateTokens } = await import('../context.js');
  const t = await boot();
  const mentions = [];
  for (let i = 0; i < 30; i++) {
    const text = Array.from({ length: 200 }, (_, n) => `## Section ${n} of file ${i} ` + 'y'.repeat(100)).join('\n');
    mentions.push('@' + (await t.post('/save', { sessionId: 'a', text, name: `f${i}.md` })).rel);
  }
  const note = (await t.step([user(mentions.join(' '))]))[1].content[0].text;
  assert.ok(estimateTokens(note) < 2500, String(estimateTokens(note)));
  for (let i = 0; i < 30; i++) assert.ok(note.includes(`f${i}.md —`), 'lists f' + i);
});

// A session surface that follows the host's replace protocol.
function fakeSession(id, cwd) {
  const events = [], nodes = [];
  return {
    id, header: { cwd }, events, surface: { nodes },
    eventAt: (seq) => events[seq],
    deriveEventMessage: (e) => e.data.message,
    append(type, data, opts) {
      const seq = events.push({ type, data }) - 1;
      if (opts?.surfaceOp === 'append') nodes.push(seq);
      else if (opts?.surfaceOp) {
        assert.deepEqual(opts.sourceEventSeqs, [opts.surfaceOp.startSeq]);
        assert.equal(events[seq - 1].type, 'compaction/prune', 'price event directly before the replacement');
        nodes.splice(nodes.indexOf(opts.surfaceOp.startSeq), 1, seq);
      }
      return { seq };
    },
  };
}
const readResult = (file, turn, n = 90) => ({
  turn, step: 1,
  message: { id: 't' + turn, role: 'tool', toolCallId: 'c' + turn, source: { kind: 'tool', callId: 'c' + turn }, content: [{ type: 'text', text: `<path>${file}</path>\n` + 'data '.repeat(2000) }] },
  meta: { path: file, offset: 1, totalLines: 400, lines: Array.from({ length: n }, (_, i) => ({ number: i + 1, text: 'x' })) },
});

test('old reads of staged files are released once, the last turn and other files are kept', async () => {
  const services = { tokenMeter: { estimateMessage: () => 2500 } };
  const run = async (config) => {
    const t = await boot(config, { services });
    const s = fakeSession('a', t.ws);
    const staged = path.join(t.dir, 'a.log');
    s.append('tool/result', readResult(staged, 1), { surfaceOp: 'append' });
    s.append('tool/result', readResult(path.join(t.ws, 'src.js'), 1), { surfaceOp: 'append' });
    s.append('tool/result', readResult(staged, 2), { surfaceOp: 'append' });
    const step = (turn) => t.events['agent/pre-step']({ agent: { session: s }, turn, messages: [user('next')] }, async () => ({ kind: 'enter', messages: [user('next')] }));
    await step(3);
    const texts = () => s.surface.nodes.map((n) => s.events[n].data.message.content[0].text);
    return { s, step, texts };
  };
  const { s, step, texts } = await run({});
  assert.match(texts()[0], /Lines 1-90 of 400 were shown here .*offset=1/s);
  assert.ok(texts()[0].length < 400);
  assert.match(texts()[1], /data data/);
  assert.match(texts()[2], /data data/);
  assert.match(s.events[0].data.message.content[0].text, /data data/, 'the log keeps the original');
  const count = s.events.length;
  await step(3);
  assert.equal(s.events.length, count, 'not released twice');
  await step(4);
  assert.match(texts()[2], /were shown here/);
  assert.match((await run({ releaseOldReads: false })).texts()[0], /data data/);
});
