/* dsh-clean-paste — client (WebUI) entry.
 *
 * Registers:
 *   - conversation.input.dock       -> cards ABOVE the composer (per composer, per session)
 *   - conversation.chat.user.before -> collapsed card on a SENT user message that references a staged file
 *   - shell.overlay                 -> the slide-over viewer (editable file, image preview, actions)
 *
 * Cards are plugin-owned *drafts* (not session-log-derived), so they persist in
 * localStorage keyed by session id and survive session switches + reloads.
 * All styles are scoped under the .dcp- prefix and rendered as React <style>
 * elements (unmounted with the component). No host DOM is rewritten.
 */
window.__ModuleLoader__.load({
  id: 'dsh-clean-paste',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useReducer, useRef, useCallback, useSyncExternalStore } = React;

    const API = '/dsh-clean-paste';
    const LS_PREFIX = 'dcp:cards:';

    const DEFAULTS = {
      enableTextToFile: true, charThreshold: 1500, lineThreshold: 30,
      smartAutoNaming: true, imageMode: 'native', saveDir: '.dsh/pastes',
      warnOnSecrets: true, cleanupOnSessionDelete: false,
      maxPasteBytes: 5 * 1024 * 1024, debug: false,
    };
    let SETTINGS = { ...DEFAULTS };
    let settingsLoaded = false;
    async function loadSettings() {
      try {
        const r = await fetch(API + '/config', { credentials: 'same-origin' });
        if (r.ok) { const j = await r.json(); SETTINGS = Object.assign({ ...DEFAULTS }, j); }
      } catch {}
      settingsLoaded = true;
    }

    // ---------------- theme ----------------
    const claudeStyle = () => !!(document.body && document.body.hasAttribute('data-dsh-claude-style'));
    function cv(name, fallback) {
      try { const v = getComputedStyle(document.documentElement).getPropertyValue(name); return (v && v.trim()) || fallback; }
      catch { return fallback; }
    }
    function themeTokens() {
      if (claudeStyle()) {
        return {
          card: cv('--dsh-claude-card', '#ffffff'),
          chip: cv('--dsh-claude-chip', '#f9f9f9'),
          border: cv('--dsh-claude-billing-card-border', '1px solid rgba(120,120,120,.25)'),
          radius: cv('--dsh-claude-billing-card-radius', '10px'),
          divider: cv('--dsh-claude-divider', 'rgba(120,120,120,.15)'),
          hover: cv('--dsh-claude-hover-bg', 'rgba(120,120,120,.08)'),
          codeFg: cv('--dsh-claude-inline-code-fg', '#161616'),
          codeBg: cv('--dsh-claude-inline-code-bg', 'rgba(120,120,120,.06)'),
          run: cv('--dsh-claude-run-color', 'var(--dsw-alias-brand-primary)'),
          label: cv('--dsw-alias-label-primary', '#111'),
          label2: cv('--dsw-alias-label-secondary', '#555'),
          accent: '#d97757',
          badgeBg: cv('--dsh-claude-inline-code-bg', 'rgba(217,119,87,.12)'),
          fontCode: cv('--dsh-claude-font-code', 'ui-monospace, SFMono-Regular, Menlo, monospace'),
        };
      }
      return {
        card: cv('--dsw-alias-bg-layer-1', '#fff'),
        chip: cv('--dsw-alias-bg-layer-2', '#f6f6f6'),
        border: cv('--dsw-alias-border-l1', '1px solid rgba(120,120,120,.22)'),
        radius: '8px',
        divider: cv('--dsw-alias-border-l1', 'rgba(120,120,120,.18)'),
        hover: cv('--dsw-alias-bg-overlay', 'rgba(120,120,120,.07)'),
        codeFg: cv('--dsw-alias-label-primary', '#111'),
        codeBg: cv('--dsw-alias-bg-overlay', 'rgba(120,120,120,.06)'),
        run: cv('--dsw-alias-brand-primary', '#247bbf'),
        label: cv('--dsw-alias-label-primary', '#111'),
        label2: cv('--dsw-alias-label-secondary', '#555'),
        accent: cv('--dsw-alias-state-warn-primary', '#c9821d'),
        badgeBg: cv('--dsw-alias-state-warn-primary', 'rgba(201,130,29,.14)'),
        fontCode: cv('--dsw-alias-font-code', 'ui-monospace, SFMono-Regular, Menlo, monospace'),
      };
    }

    // ---------------- CSS (scoped under .dcp-) ----------------
    const CSS = [
      '.dcp-dock{display:flex;flex-wrap:wrap;gap:6px;padding:0 0 2px;max-width:100%}',
      '.dcp-card{display:inline-flex;align-items:center;gap:8px;max-width:100%;background:var(--dcp-card,#fff);border:var(--dcp-border,1px solid rgba(120,120,120,.22));border-radius:var(--dcp-radius,8px);padding:5px 10px;font-size:12px;line-height:1.35;color:var(--dcp-label,#111);cursor:pointer;box-sizing:border-box}',
      '.dcp-card:hover{background:var(--dcp-hover,rgba(120,120,120,.07))}',
      '.dcp-badge{font-size:10px;font-weight:600;letter-spacing:.03em;padding:1px 6px;border-radius:9999px;background:var(--dcp-badgebg,rgba(120,120,120,.12));color:var(--dcp-accent,#247bbf);white-space:nowrap}',
      '.dcp-badge.secret{background:var(--dcp-warnbg,rgba(201,130,29,.16));color:var(--dcp-accent,#c9821d)}',
      '.dcp-name{font-weight:600;max-width:46ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-meta{color:var(--dcp-label2,#555);white-space:nowrap}',
      '.dcp-preview{color:var(--dcp-label2,#555);max-width:60ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-actions{display:inline-flex;gap:4px}',
      '.dcp-actions button{font-size:11px;padding:1px 7px;border-radius:6px;cursor:pointer;background:var(--dcp-chip,#f6f6f6);border:var(--dcp-border,1px solid rgba(120,120,120,.22));color:var(--dcp-label,#111)}',
      '.dcp-actions button:hover{background:var(--dcp-hover,rgba(120,120,120,.12))}',
      '.dcp-card-collapsed{display:inline-flex;align-items:center;gap:8px;max-width:100%;background:var(--dcp-card,#fff);border:var(--dcp-border,1px solid rgba(120,120,120,.22));border-radius:var(--dcp-radius,8px);padding:4px 10px;font-size:12px;color:var(--dcp-label,#111);cursor:pointer}',
      '.dcp-card-collapsed:hover{background:var(--dcp-hover,rgba(120,120,120,.07))}',
      '.dcp-overlay{position:fixed;inset:0;z-index:2147480000;display:flex;justify-content:flex-end}',
      '.dcp-overlay::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.18)}',
      '.dcp-viewer{position:relative;width:min(560px,92vw);height:100%;box-sizing:border-box;background:var(--dcp-card,#fff);border-left:var(--dcp-border,1px solid rgba(120,120,120,.22));display:flex;flex-direction:column;box-shadow:-12px 0 30px rgba(0,0,0,.18)}',
      '.dcp-v-head{display:flex;align-items:center;gap:8px;padding:10px 12px;border-bottom:var(--dcp-divider,1px solid rgba(120,120,120,.18))}',
      '.dcp-v-head .dcp-fname{font-weight:600;font-size:13px;flex:1;min-width:0;border:0;background:transparent;color:var(--dcp-label,#111)}',
      '.dcp-v-head .dcp-fname:focus{outline:none}',
      '.dcp-v-stats{font-size:11px;color:var(--dcp-label2,#555);white-space:nowrap}',
      '.dcp-v-body{flex:1;display:flex;min-height:0}',
      '.dcp-v-editor-wrap{flex:1;display:flex;min-height:0}',
      '.dcp-v-linenums{font-family:var(--dcp-fontcode,ui-monospace,monospace);font-size:12px;line-height:1.5;color:var(--dcp-label2,#777);padding:10px 8px 10px 10px;text-align:right;user-select:none;overflow:hidden;max-height:100%}',
      '.dcp-v-editor{flex:1;font-family:var(--dcp-fontcode,ui-monospace,monospace);font-size:12px;line-height:1.5;padding:10px;box-sizing:border-box;border:0;background:transparent;color:var(--dcp-label,#111);resize:none;white-space:pre;overflow:auto}',
      '.dcp-v-editor:focus{outline:none}',
      '.dcp-v-img{flex:1;display:flex;align-items:center;justify-content:center;padding:12px;overflow:auto}',
      '.dcp-v-img img{max-width:100%;max-height:100%;border-radius:6px}',
      '.dcp-v-foot{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:var(--dcp-divider,1px solid rgba(120,120,120,.18));font-size:11px;color:var(--dcp-label2,#555)}',
      '.dcp-v-foot button{font-size:12px;padding:4px 10px;border-radius:6px;cursor:pointer;background:var(--dcp-chip,#f6f6f6);border:var(--dcp-border,1px solid rgba(120,120,120,.22));color:var(--dcp-label,#111)}',
      '.dcp-v-foot button:hover{background:var(--dcp-hover,rgba(120,120,120,.12))}',
      '.dcp-v-foot button.dcp-danger{color:var(--dcp-accent,#c9821d)}',
      '.dcp-v-notice{font-size:11px;color:var(--dcp-accent,#c9821d)}',
      '.dcp-v-readonly{font-size:11px;color:var(--dcp-label2,#777);font-style:italic}',
      '.dcp-cos{background:var(--dcp-card,#fff);color:var(--dcp-label,#111)}',
    ].join('\n');

    // ---------------- DOM helpers ----------------
    // The paste event target is the composer input itself or a text node inside it;
    // walk up so the check holds for both the Lexical contenteditable root and its children.
    const isComposerInput = (n) => {
      if (!n || !(n instanceof Node)) return false;
      let el = n.nodeType === 1 ? n : n.parentElement;
      while (el && el !== document.documentElement) {
        if (el.hasAttribute && el.hasAttribute('data-composer-input')) return true;
        if (el.classList && el.classList.contains('QV5bUW_input')) return true;
        if (el.isContentEditable === true && el.getAttribute('role') === 'textbox') return true;
        el = el.parentElement;
      }
      return false;
    };
    // Resolve the composer element for a paste event target: the target itself, or
    // the nearest composer ancestor (a paste target may be a text node or a child).
    function composerFromEvent(target) {
      let el = target ? (target.nodeType === 1 ? target : target.parentElement) : null;
      while (el && el !== document.documentElement) {
        if (isComposerInput(el)) return el;
        el = el.parentElement;
      }
      return null;
    }
    function sessionIdOf(node) {
      let el = node;
      for (let i = 0; el && i < 40; i++) {
        const s = el.getAttribute && (el.getAttribute('data-conversation-session') || el.getAttribute('data-sidebar-right-session'));
        if (s) return s;
        el = el.parentElement;
      }
      const region = node && node.closest && node.closest('[data-conversation-session], [data-sidebar-right-session]');
      return region ? (region.getAttribute('data-conversation-session') || region.getAttribute('data-sidebar-right-session')) : null;
    }

    // ---------------- drafts store (localStorage) ----------------
    function loadCards(sessionId) {
      try { const raw = localStorage.getItem(LS_PREFIX + (sessionId || '')); return raw ? JSON.parse(raw) : []; } catch { return []; }
    }
    let cardsVersion = 0;
    const cardsSubs = new Set();
    function persistCards(sessionId, cards) {
      try { localStorage.setItem(LS_PREFIX + (sessionId || ''), JSON.stringify(cards)); } catch {}
      cardsVersion++;
      for (const f of cardsSubs) f();
    }
    const subCards = (fn) => { cardsSubs.add(fn); return () => cardsSubs.delete(fn); };
    const getCardsVersion = () => cardsVersion;

    // ---------------- viewer store ----------------
    let _store = { viewer: null };
    const _subs = new Set();
    function setStore(patch) { _store = Object.assign({}, _store, patch); for (const f of _subs) f(); }
    const subscribeStore = (fn) => { _subs.add(fn); return () => _subs.delete(fn); };
    const getStore = () => _store;

    // ---------------- naming / secrets / stats ----------------
    const stripBom = (s) => s.replace(/^\uFEFF/, '');
    function detectSecrets(text) {
      const pats = [
        /\bsk-[A-Za-z0-9]{8,}\b/, /\bBearer\s+[A-Za-z0-9._\-]{8,}\b/, /\bAKIA[0-9A-Z]{16}\b/,
        /\bghp_[A-Za-z0-9]{8,}\b/, /\bgithub_pat_[A-Za-z0-9]{8,}\b/, /\bxox[bap]-[A-Za-z0-9\-]{8,}\b/,
        /\bAKF[A-Z0-9]{16}\b/, /\bAIza[0-9A-Za-z_\-]{20,}\b/,
        /-----BEGIN (?:RSA |EC |DSA |PGP )?PRIVATE KEY-----/i,
      ];
      let n = 0; for (const p of pats) if (p.test(text)) n++; return n;
    }
    function langExt(text) {
      const t = text.trim();
      if (/^\s*\{/.test(t) && /"\w+"\s*:/.test(t)) return 'json';
      if (/^\s*\[/.test(t) && /^\s*\]\s*$/.test(t)) return 'json';
      if (/^\s*(def |class |import |from )/m.test(t)) return 'py';
      if (/^\s*(<\?xml|<!DOCTYPE)/i.test(t)) return 'xml';
      if (/\bSELECT\b[\s\S]*\bFROM\b/i.test(t) || /\bCREATE\s+TABLE\b/i.test(t)) return 'sql';
      if (/^---\s*\n/m.test(t) || /^\|.+\|/m.test(t)) return 'md';
      if (/^\s*(#?include |int |void |struct )/.test(t)) return 'c';
      if (/^\s*(package |public |class |interface )/m.test(t) && /;\s*$/.test(t.split('\n')[0] || '')) return 'java';
      return null;
    }
    function smartName(text) {
      const t = stripBom(text);
      const heading = t.match(/^#{1}\s+(.+)$/m);
      if (heading) {
        let name = heading[1].trim().replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, '-').slice(0, 48);
        if (name) return name + '.txt';
      }
      const err = t.match(/\b([A-Za-z_$][\w$]*(?:Error|Exception|Warning|Fault))\b/);
      if (err) return err[1] + '.log';
      const ext = langExt(t);
      if (ext) return 'paste-' + ext;
      return 'paste-' + Date.now() + '.txt';
    }
    function lineCount(s) { if (!s) return 0; let n = 1; for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++; return n; }
    function firstLines(s, k) { const a = s.replace(/\r\n/g, '\n').split('\n'); const out = []; for (let i = 0; i < a.length && i < k; i++) out.push(a[i].slice(0, 200)); return out; }
    function fmtBytes(n) { if (n < 1024) return n + ' B'; if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'; return (n / 1024 / 1024).toFixed(2) + ' MB'; }

    // ---------------- mention form (Phase 1c) ----------------
    function mentionFor(rel) {
      const path = String(rel || '').replace(/\\/g, '/');
      if (/\s/.test(path)) return '@"' + path + '"';
      return '@' + path;
    }

    // ---------------- HTTP to host ----------------
    async function api(method, path, body) {
      const res = await fetch(API + path, {
        method, credentials: 'same-origin',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) throw new Error('dsh-clean-paste http ' + res.status);
      return res.json();
    }
    const inFlight = new Map();
    function track(name, promise) { inFlight.set(name, promise); promise.catch(() => {}).then(() => inFlight.delete(name)); return promise; }
    async function stageText(sessionId, text, name) {
      const p = api('POST', '/save', { sessionId, text, name }).then((r) => { if (!r.ok) throw new Error('save failed: ' + (r.error || '')); return r; });
      return track(name, p);
    }
    async function stageImage(sessionId, name, mime, dataBase64) {
      const p = api('POST', '/save-image', { sessionId, name, mime, dataBase64 }).then((r) => { if (!r.ok) throw new Error('save-image failed: ' + (r.error || '')); return r; });
      return track(name, p);
    }
    async function removeFile(sessionId, name) {
      const p = inFlight.get(name);
      if (p) { try { await p; } catch {} }
      try { await api('POST', '/delete', { session: sessionId, name }); } catch {}
    }
    async function readBack(sessionId, name) {
      const r = await api('GET', '/read?session=' + encodeURIComponent(sessionId) + '&name=' + encodeURIComponent(name));
      if (!r.ok) throw new Error('read failed: ' + (r.error || ''));
      return r;
    }
    async function renameFile(sessionId, name, newName) {
      const r = await api('POST', '/rename', { session: sessionId, name, newName });
      if (!r.ok) throw new Error('rename failed: ' + (r.error || ''));
      return r;
    }
    function saveText(sessionId, name, text) {
      return api('POST', '/save', { sessionId, text: text, name: name }).then((r) => { if (!r.ok) throw new Error('save failed: ' + (r.error || '')); return r; });
    }

    // ---------------- composer insertion ----------------
    function composerInputEl() { return document.querySelector('[data-composer-input], .QV5bUW_input'); }
    function insertIntoComposer(text, composerEl) {
      const inp = (composerEl && composerEl.isContentEditable) ? composerEl : composerInputEl();
      if (inp && inp.isContentEditable) {
        try { if (document.execCommand('insertText', false, text)) return; } catch {}
        try {
          inp.focus();
          const sel = window.getSelection();
          if (sel && sel.rangeCount) { const r = sel.getRangeAt(0); r.deleteContents(); r.insertNode(document.createTextNode(text)); r.collapse(false); }
        } catch {}
      }
    }

    // ---------------- image normalization (bmp/tiff/webp -> PNG) ----------------
    function blobToPngBlob(blob) {
      return new Promise((resolve, reject) => {
        if (typeof createImageBitmap !== 'function') { reject(new Error('createImageBitmap unavailable')); return; }
        createImageBitmap(blob).then((bmp) => {
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width; canvas.height = bmp.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bmp, 0, 0);
          canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('toBlob failed'))), 'image/png');
        }).catch(reject);
      });
    }
    function modelIsVision() {
      // Best-effort: read the composer's model id and check a vision hint.
      try {
        const m = document.querySelector('[data-model-id], [data-model-name]');
        if (!m) return false;
        const id = m.getAttribute('data-model-id') || m.getAttribute('data-model-name') || '';
        return /vision|vl|gpt-4o|gpt-4\.1|multimodal|omni/i.test(id);
      } catch { return false; }
    }

    // =================================================================
    // React components
    // =================================================================
    function themeStyle(t) {
      return {
        '--dcp-card': t.card, '--dcp-chip': t.chip, '--dcp-border': t.border,
        '--dcp-radius': t.radius, '--dcp-divider': t.divider, '--dcp-hover': t.hover,
        '--dcp-label': t.label, '--dcp-label2': t.label2, '--dcp-accent': t.accent,
        '--dcp-warnbg': t.badgeBg, '--dcp-badgebg': t.badgeBg, '--dcp-fontcode': t.fontCode,
      };
    }

    function DcpCard({ card, onOpen, onRemove, onConvert }) {
      return h('div', {
        className: 'dcp-card', role: 'button', tabIndex: 0,
        title: mentionFor(card.rel),
        onClick: () => onOpen(card),
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(card); } },
      },
        h('span', { className: 'dcp-badge' + (card.secret ? ' secret' : ''), title: card.secret ? 'May contain a key or token — warn only' : 'Staged paste' }, card.secret ? 'PASTE · secret' : 'PASTE'),
        h('span', { className: 'dcp-name' }, card.name),
        h('span', { className: 'dcp-meta' }, (card.lines || 0) + ' lines · ' + fmtBytes(card.bytes || 0)),
        card.preview ? h('span', { className: 'dcp-preview' }, card.preview) : null,
        h('span', { className: 'dcp-actions', onClick: (e) => e.stopPropagation() },
          h('button', { type: 'button', title: 'Open viewer', onClick: () => onOpen(card) }, 'Open'),
          h('button', { type: 'button', title: 'Convert to inline text', onClick: () => onConvert(card) }, 'Inline'),
          h('button', { type: 'button', title: 'Remove staged file', className: 'dcp-danger', onClick: () => onRemove(card) }, 'Remove'),
        ),
      );
    }

    function DcpDock(props) {
      const nodeRef = useRef(null);
      const [sessionId, setSessionId] = useState(props.sessionId || (props.session && props.session.id) || null);
      const [theme, setTheme] = useState(() => themeTokens());
      useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);

      useEffect(() => {
        const node = nodeRef.current;
        const s0 = sessionIdOf(node) || sessionId;
        if (s0 !== sessionId) setSessionId(s0);
        let obs = null;
        try {
          const region = (node && node.closest('[data-conversation], [data-composer-variant], [data-composer-card], [data-sidebar-right-session], [data-conversation-session]')) || document.body;
          if (region && region.nodeType === 1) {
            obs = new MutationObserver(() => {
              const s = sessionIdOf(region);
              if (s && s !== sessionId) setSessionId(s);
            });
            obs.observe(region, { attributes: true, subtree: true });
          }
        } catch {}
        let tObs = null;
        try { tObs = new MutationObserver(() => setTheme(themeTokens())); tObs.observe(document.body, { attributes: true, attributeFilter: ['data-dsh-claude-style'] }); } catch {}
        return () => { if (obs) { try { obs.disconnect(); } catch {} } if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);

      const cards = loadCards(sessionId || '');

      const onOpen = useCallback((card) => {
        setStore({ viewer: { sessionId: sessionId, file: card, readOnly: false } });
      }, [sessionId]);
      const onRemove = useCallback(async (card) => {
        await removeFile(sessionId, card.name);
        persistCards(sessionId, loadCards(sessionId).filter((c) => c.name !== card.name));
        if (_store.viewer && _store.viewer.file && _store.viewer.file.name === card.name) setStore({ viewer: null });
      }, [sessionId]);
      const onConvert = useCallback(async (card) => {
        let text = '';
        try { const r = await readBack(sessionId, card.name); text = r.text || ''; } catch {}
        insertIntoComposer(text);
        await removeFile(sessionId, card.name);
        persistCards(sessionId, loadCards(sessionId).filter((c) => c.name !== card.name));
        if (_store.viewer && _store.viewer.file && _store.viewer.file.name === card.name) setStore({ viewer: null });
      }, [sessionId]);

      return h('div', {
        ref: nodeRef, className: 'dcp-dock', style: themeStyle(theme),
      }, cards.map((c) => h(DcpCard, { key: c.name, card: c, onOpen: onOpen, onRemove: onRemove, onConvert: onConvert })));
    }

    function DcpUserBeforeSelect({ owner }) {
      let text = '';
      if (owner) {
        text = owner.text || owner.messageText || (owner.message && (owner.message.text || owner.message.content)) || (typeof owner.content === 'string' ? owner.content : '') || '';
      }
      if (!text || text.indexOf('[dsh-clean-paste:') < 0) return null;
      const m = text.match(/\[dsh-clean-paste:([^\]]+)\]/);
      if (!m) return null;
      const info = m[1];
      const sep = info.indexOf(' · ');
      const fname = (sep > 0 ? info.slice(0, sep) : info).trim();
      const rest = sep > 0 ? info.slice(sep + 3) : '';
      const s = (owner && owner.sessionId) || '';
      return h('div', {
        className: 'dcp-card-collapsed', role: 'button', tabIndex: 0, title: 'Open staged file',
        onClick: () => setStore({ viewer: { sessionId: s, file: { name: fname, rel: '.dsh/pastes/' + fname, bytes: 0, lines: 0, mime: 'text/plain', secret: false }, readOnly: true } }),
      },
        h('span', { className: 'dcp-badge' }, 'PASTE'),
        h('span', { className: 'dcp-name' }, fname),
        rest ? h('span', { className: 'dcp-meta' }, rest) : null,
      );
    }

    function DcpViewer() {
      const store = useSyncExternalStore(subscribeStore, getStore, getStore);
      const viewer = store.viewer;
      const [theme, setTheme] = useState(() => themeTokens());
      const [text, setText] = useState('');
      const [imgUrl, setImgUrl] = useState(null);
      const [loading, setLoading] = useState(false);
      const [err, setErr] = useState(null);
      const [saved, setSaved] = useState(false);
      const saveTimer = useRef(null);
      const editorRef = useRef(null);
      const gutterRef = useRef(null);

      useEffect(() => {
        let tObs = null;
        try { tObs = new MutationObserver(() => setTheme(themeTokens())); tObs.observe(document.body, { attributes: true, attributeFilter: ['data-dsh-claude-style'] }); } catch {}
        return () => { if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);

      const file = viewer && viewer.file;
      const sessionId = viewer && viewer.sessionId;
      const readOnly = viewer && viewer.readOnly;
      const isImage = file && (file.mime || '').indexOf('image/') === 0;

      useEffect(() => {
        if (!file || readOnly) return;
        let alive = true;
        setLoading(true); setErr(null);
        (async () => {
          try {
            const r = await readBack(sessionId, file.name);
            if (!alive) return;
            if (isImage) { if (r.imageBase64) setImgUrl('data:' + (r.mime || file.mime) + ';base64,' + r.imageBase64); }
            else { setText(r.text || ''); }
          } catch (e) { if (alive) setErr(e.message); }
          finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
      }, [file && file.name, sessionId, readOnly]);

      const doSave = useCallback(async () => {
        if (readOnly) return;
        try {
          const r = await saveText(sessionId, file.name, text);
          file.bytes = r.bytes; file.lines = r.lines;
          setSaved(true); setTimeout(() => setSaved(false), 1500);
        } catch (e) { setErr(e.message); }
      }, [sessionId, file, text, readOnly]);

      const onEditorChange = useCallback((e) => {
        setText(e.target.value); setSaved(false);
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(doSave, 600);
      }, [doSave]);

      const onGutterScroll = useCallback((e) => {
        if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop;
      }, []);

      const doRename = useCallback(async () => {
        const el = document.querySelector('.dcp-v-head .dcp-fname');
        if (!el) return;
        const newName = (el.value || '').trim();
        if (!newName || newName === file.name) return;
        try {
          const r = await renameFile(sessionId, file.name, newName);
          file.name = r.filename; file.rel = r.rel;
          setStore({ viewer: { sessionId: sessionId, file: file, readOnly: readOnly } });
          persistCards(sessionId, loadCards(sessionId).map((c) => (c.name === r.oldName ? Object.assign({}, c, { name: r.filename, rel: r.rel }) : c)));
        } catch (e) { setErr(e.message); }
      }, [sessionId, file, readOnly]);

      const doConvert = useCallback(async () => {
        let t = text;
        if (!t) { try { const r = await readBack(sessionId, file.name); t = r.text || ''; } catch {} }
        insertIntoComposer(t);
        setStore({ viewer: null });
        await removeFile(sessionId, file.name);
        persistCards(sessionId, loadCards(sessionId).filter((c) => c.name !== file.name));
      }, [sessionId, file, text]);

      const doCopyMention = useCallback(async () => {
        try { await navigator.clipboard.writeText(mentionFor(file.rel)); } catch {}
      }, [file]);

      const close = useCallback(() => setStore({ viewer: null }), []);
      const remove = useCallback(async () => {
        await removeFile(sessionId, file.name);
        setStore({ viewer: null });
        persistCards(sessionId, loadCards(sessionId).filter((c) => c.name !== file.name));
      }, [sessionId, file]);

      if (!viewer) return null;
      const lines = text ? lineCount(text) : (file.lines || 0);
      const gutter = [];
      for (let i = 1; i <= Math.min(lines, 5000); i++) gutter.push(i);

      return h('div', {
        className: 'dcp-overlay', role: 'dialog', 'aria-modal': 'true',
        style: themeStyle(theme),
        onClick: (e) => { if (e.target === e.currentTarget) close(); },
        onKeyDown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } },
      },
        h('div', { className: 'dcp-viewer dcp-cos' },
          h('div', { className: 'dcp-v-head' },
            h('input', { className: 'dcp-fname', value: file.name, disabled: readOnly, onChange: doRename, onBlur: doRename, title: 'Rename staged file' }),
            h('span', { className: 'dcp-v-stats' }, (lines || 0) + ' lines · ' + fmtBytes(file.bytes || 0) + (file.secret ? ' · may contain a secret' : '')),
          ),
          h('div', { className: 'dcp-v-body' },
            isImage
              ? h('div', { className: 'dcp-v-img' }, imgUrl ? h('img', { src: imgUrl, alt: file.name }) : h('span', { className: 'dcp-v-notice' }, loading ? 'loading…' : 'image not loaded'))
              : h('div', { className: 'dcp-v-editor-wrap' },
                  h('div', { ref: gutterRef, className: 'dcp-v-linenums' }, gutter.map((n) => h('div', { key: n }, String(n)))),
                  h('textarea', { ref: editorRef, className: 'dcp-v-editor', value: readOnly ? '(read-only)' : text, readOnly: readOnly, onChange: onEditorChange, onScroll: onGutterScroll, spellCheck: false, wrap: 'off' }),
                ),
          ),
          h('div', { className: 'dcp-v-foot' },
            readOnly ? h('span', { className: 'dcp-v-readonly' }, 'read-only (file edited or removed since send)')
              : h('span', { className: 'dcp-v-notice' }, saved ? 'saved' : (err ? ('error: ' + err) : (loading ? 'loading…' : 'autosave on edit'))),
            h('button', { type: 'button', onClick: doConvert }, 'Convert to inline text'),
            h('button', { type: 'button', onClick: doCopyMention }, 'Copy mention'),
            h('button', { type: 'button', onClick: close }, 'Close'),
            h('button', { type: 'button', className: 'dcp-danger', onClick: remove }, 'Remove file'),
          ),
        ),
      );
    }

    // =================================================================
    // Paste interception
    // =================================================================
    async function handleImagePaste(ev, cd, item, sid) {
      // returns a staged record or null (null => keep native)
      const mode = SETTINGS.imageMode;
      if (mode === 'native') return null;
      if (mode === 'file-for-non-vision' && modelIsVision()) return null;
      // 'file-always' or 'file-for-non-vision' (non-vision): stage
      const blob = item.getAsFile();
      if (!blob) return null;
      let png = blob, mime = 'image/png';
      try { png = await blobToPngBlob(blob); } catch { png = blob; mime = blob.type || 'image/png'; }
      const bytes = await png.arrayBuffer();
      const b64 = btoa(Array.prototype.map.call(new Uint8Array(bytes), (x) => String.fromCharCode(x)).join(''));
      const name = 'img-' + Date.now() + '.png';
      const r = await stageImage(sid, name, mime, b64);
      return { name: r.filename, rel: r.rel, bytes: r.bytes, lines: 0, mime: mime, secret: false };
    }

    // Official insertion path: inputActions.setDraft (the only draft API) inserts at
    // the caret by reconstructing before + text + after. execCommand is the fallback
    // when the slot does not provide setDraft.
    function readComposerSelection(composerEl) {
      try {
        if (!composerEl) return null;
        if (composerEl.querySelector && composerEl.querySelector('[data-lexical-decorator]')) return null;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return null;
        const range = selection.getRangeAt(0);
        if (!composerEl.contains(range.startContainer) || !composerEl.contains(range.endContainer)) return null;
        const probe = document.createRange();
        probe.selectNodeContents(composerEl);
        probe.setEnd(range.startContainer, range.startOffset);
        const start = probe.toString().length;
        probe.setEnd(range.endContainer, range.endOffset);
        const end = probe.toString().length;
        return end >= start ? { start, end } : null;
      } catch { return null; }
    }

    function restoreComposerCaret(composerEl, offset) {
      const place = () => {
        try {
          const walker = document.createTreeWalker(composerEl, NodeFilter.SHOW_TEXT);
          let seen = 0, target = null, targetOffset = 0;
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const len = node.nodeValue ? node.nodeValue.length : 0;
            if (seen + len >= offset) { target = node; targetOffset = offset - seen; break; }
            seen += len;
          }
          if (!target) return;
          const selection = window.getSelection();
          if (!selection) return;
          const range = document.createRange();
          range.setStart(target, targetOffset);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
          if (typeof composerEl.focus === 'function') composerEl.focus();
        } catch {}
      };
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(place); else place();
    }

    function insertDraftText(text, draft, setDraft, composerEl) {
      if (typeof setDraft !== 'function' || text === '') return false;
      const base = typeof draft === 'string' ? draft : '';
      const caret = readComposerSelection(composerEl);
      if (caret === null) { setDraft(base === '' ? text : base + '\n' + text); return false; }
      const before = base.slice(0, caret.start);
      const after = base.slice(caret.end);
      const lead = before === '' || before.slice(-1) === '\n' ? '' : '\n';
      const tail = after === '' || after.slice(0, 1) === '\n' ? '' : '\n';
      const inserted = lead + text + tail;
      setDraft(before + inserted + after);
      restoreComposerCaret(composerEl, caret.start + inserted.length);
      return true;
    }

    function insertAtComposer(composerEl, setDraft, draft, text) {
      if (typeof setDraft === 'function' && insertDraftText(text, draft, setDraft, composerEl)) return;
      insertIntoComposer(text, composerEl);
    }

    function pasteHandler(e, composerEl, setDraft, sessionIdOverride, draft) {
      if (!SETTINGS.enableTextToFile) return false;
      const target = e.target;
      if (!target || !isComposerInput(target)) return false;
      if (e.clipboardData && (e.ctrlKey || e.metaKey) && e.shiftKey) return false; // Ctrl/Cmd+Shift+V plain-text bypass
      const cd = e.clipboardData;
      if (!cd) return false;
      const sid = sessionIdOverride || sessionIdOf(target) || 'session';
      const hasImage = cd.types && Array.prototype.some.call(cd.types, (t) => /image\//i.test(t));

      let text = null;
      try {
        text = cd.getData('text/plain');
        if (!text) {
          const html = cd.getData('text/html');
          if (html) { const d = document.createElement('div'); d.innerHTML = html; text = d.textContent || ''; }
        }
      } catch {}

      const textOver = text != null && (text.length > SETTINGS.charThreshold || lineCount(text) > SETTINGS.lineThreshold);
      const wantStageText = textOver && text.length > 0;
      const wantStageImage = hasImage && SETTINGS.imageMode !== 'native';
      if (!wantStageText && !wantStageImage) return false; // short/inline paste untouched

      e.preventDefault();
      (async () => {
        try {
          if (wantStageImage) {
            const item = cd.items && Array.prototype.find.call(cd.items, (it) => (it.type || '').indexOf('image/') === 0);
            if (item && item.getAsFile) {
              const rec = await handleImagePaste(e, cd, item, sid);
              if (rec) {
                insertAtComposer(composerEl, setDraft, draft, mentionFor(rec.rel));
                const cards = loadCards(sid);
                if (!cards.some((c) => c.name === rec.name)) cards.push(rec);
                persistCards(sid, cards);
              }
            }
          }
          if (wantStageText) {
            const name = SETTINGS.smartAutoNaming ? smartName(text) : ('paste-' + Date.now() + '.txt');
            const r = await stageText(sid, text, name);
            const first = firstLines(text, 2);
            const record = {
              name: r.filename, rel: r.rel, bytes: r.bytes, lines: r.lines, mime: 'text/plain',
              secret: SETTINGS.warnOnSecrets ? detectSecrets(text) > 0 : false, preview: first[0] || '',
            };
            insertAtComposer(composerEl, setDraft, draft, mentionFor(record.rel));
            const cards = loadCards(sid);
            if (!cards.some((c) => c.name === record.name)) cards.push(record);
            persistCards(sid, cards);
          }
          if (SETTINGS.debug) console.debug('dsh-clean-paste staged paste for', sid);
        } catch (err) {
          // Fallback: keep the text inline so nothing is lost.
          if (text) insertAtComposer(composerEl, setDraft, draft, text);
          if (SETTINGS.debug) console.warn('dsh-clean-paste staging failed; pasted inline', err && err.message);
        }
      })();
      return true;
    }

    // ===================== Paste guard (official composer API) =====================
    // Registers into conversation.input.left so it receives the official
    // inputActions.setDraft + useInput props. It registers ONE capture-phase
    // document paste listener and drives the official setDraft API (execCommand
    // fallback). The module-level lock stops two mounted composers (main +
    // sidebar) from double-handling the same paste.
    const emptyUseInput = (selector) => selector({ draft: '' });
    const selectDraft = (state) => (state != null && typeof state.draft === 'string' ? state.draft : '');
    let _pasteHandledAt = 0;

    function DcpPasteGuard(props) {
      const useInput = typeof props.useInput === 'function' ? props.useInput : emptyUseInput;
      const inputActions = props.inputActions;
      const setDraft = inputActions && typeof inputActions.setDraft === 'function' ? inputActions.setDraft : null;
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
      // Refresh the ref on EVERY render: the listener below must read the live
      // draft, not the one captured on first mount.
      const currentDraft = useInput(selectDraft);
      const draftRef = useRef(currentDraft);
      draftRef.current = currentDraft;

      useEffect(() => {
        function onPaste(e) {
          if (Date.now() - _pasteHandledAt < 300) return; // multi-composer guard
          const composerEl = composerFromEvent(e.target);
          if (pasteHandler(e, composerEl, setDraft, sessionId, draftRef.current)) {
            // preventDefault alone leaves the editor's own paste handler inserting
            // the text; stop propagation so only the staged mention is inserted.
            e.stopPropagation();
            _pasteHandledAt = Date.now();
          }
        }
        document.addEventListener('paste', onPaste, true);
        return () => document.removeEventListener('paste', onPaste, true);
      }, [sessionId, setDraft]);

      return null;
    }

    // =================================================================
    return {
      inject: ['slots'],
      apply(ctx) {
        const cleanups = [];
        // Load settings from the host.
        loadSettings();

        // Cards ABOVE the composer (per composer, per session).
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'dsh-clean-paste-cards', id: 'dsh-clean-paste-cards', order: 10,
        }, DcpDock));

        // Paste guard: receives the official inputActions.setDraft + useInput props.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'dsh-clean-paste-paste-guard', id: 'dsh-clean-paste-paste-guard', order: 100,
        }, DcpPasteGuard));

        // Collapsed card on a SENT user message (chain slot).
        ctx.slots.inject('conversation.chat.user.before', () => ctx.slots.register({
          select: (owner) => DcpUserBeforeSelect({ owner }),
        }));

        // Slide-over viewer (root overlay).
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'dsh-clean-paste-viewer', id: 'dsh-clean-paste-viewer', order: 900,
        }, DcpViewer));

        // Re-read settings if they change (volatile). Best-effort poll is avoided; we read once at boot.
        return () => { for (const c of cleanups) { try { c(); } catch {} } };
      },
    };
  },
});
