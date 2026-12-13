/* dsh-clean-paste — client (WebUI) entry.
 *
 * Registers:
 *   - conversation.input.attachments -> rail tiles INSIDE the composer card
 *                                       (priority -1 shadows the host's own
 *                                       attachment row; the host's draft
 *                                       attachments render in the same row)
 *   - conversation.input.dock       -> FALLBACK rail row for the day that
 *                                       seat's owner props are absent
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
    const { useState, useEffect, useLayoutEffect, useReducer, useRef, useCallback, useSyncExternalStore } = React;
    // Per-factory-instance tag: the host can load this client module more than
    // once (entry + plugin bundle); diagnostics tag every log with it so a
    // second instance cannot masquerade as the first.
    const INST = Math.random().toString(36).slice(2, 8);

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
    // Skin and host tokens are registered on <body> (measured: the claude skin
    // defines --dsh-claude-* on body; --dsw-alias-* likewise). Reading them off
    // documentElement returns "" and silently forces every fallback, which
    // painted light-only fallback colours (white tiles, #111 labels) in dark.
    function cv(name, fallback) {
      try {
        const v = getComputedStyle(document.body || document.documentElement).getPropertyValue(name);
        if (v && v.trim()) return v.trim();
        const h = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (h && h.trim()) || fallback;
      }
      catch { return fallback; }
    }
    function isDark() {
      try {
        return !!(document.body && document.body.hasAttribute('data-ds-dark-theme')) ||
          document.documentElement.getAttribute('data-ds-theme-source') === 'dark';
      } catch { return false; }
    }
    function themeTokens() {
      // Badge tints are color-mix over transparent so the tint sits on whatever
      // surface the tile has. Feeding the raw warn/accent COLOUR as the badge
      // background (the previous default branch) painted accent-on-accent:
      // measured badge bg rgb(245,158,11) == badge fg rgb(245,158,11) → 1:1.
      const mix = (c, pct) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;
      if (claudeStyle()) {
        const accent = cv('--dsh-claude-accent', isDark() ? '#f0a184' : '#a8502f');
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
          // Rust identity, but the flat #d97757 measured 2.5-2.7:1 as text on
          // the rust/warn tints in light — too dark for dark surfaces, too
          // light for light ones. Per-appearance fallbacks keep the hue and
          // clear 4.5:1 both ways (measured 4.6:1 light, 6.7:1 dark).
          accent,
          badgeBg: mix(accent, 15),
          warnbg: mix(accent, 18),
          fontCode: cv('--dsh-claude-font-code', 'ui-monospace, SFMono-Regular, Menlo, monospace'),
        };
      }
      // The host warn alias is ONE value (#f59e0b) in both appearances — fine
      // as text on dark (5.5:1) but 1.9:1 on the light tint. Light therefore
      // reads a light-only token (absent today, honoured if the host adds one)
      // with a dark-amber fallback that clears 4.5:1 on the light tint.
      const accent = isDark()
        ? cv('--dsw-alias-state-warn-primary', '#e8b04b')
        : cv('--dsw-alias-state-warn-primary-light', '#8a5a10');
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
        accent,
        badgeBg: mix(accent, 15),
        warnbg: mix(accent, 18),
        fontCode: cv('--dsw-alias-font-code', 'ui-monospace, SFMono-Regular, Menlo, monospace'),
      };
    }

    // Skin flips (claude-style on/off) AND appearance flips (light↔dark) change
    // every token. Watching only data-dsh-claude-style left dark↔light switches
    // unobserved, so tiles kept the stale appearance's colours until remount.
    function watchTheme(cb) {
      try {
        const obs = new MutationObserver(cb);
        obs.observe(document.body, { attributes: true, attributeFilter: ['data-dsh-claude-style', 'data-ds-dark-theme'] });
        obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-theme-source'] });
        return obs;
      } catch { return null; }
    }

    // HMR re-evaluates this module WITHOUT running the previous apply()'s
    // teardown, so the old registrations (tab type, locale namespace) stay in
    // the host registry and a fresh register throws "already registered",
    // leaving the stale definition live. Keep the latest disposer on
    // globalThis (it survives module re-evaluation) and dispose before
    // registering again; a production load registers once and never hits this.
    function reapplySafe(key, register, cleanups) {
      const bag = (typeof globalThis !== 'undefined') ? (globalThis.__dcpReg || (globalThis.__dcpReg = {})) : null;
      if (bag && typeof bag[key] === 'function') { try { bag[key](); } catch {} }
      const dispose = register();
      if (bag) bag[key] = typeof dispose === 'function' ? dispose : null;
      if (typeof dispose === 'function') cleanups.push(dispose);
    }

    // ---------------- CSS (scoped under .dcp-) ----------------
    const CSS = [
      '.dcp-dock{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:2px 8px 4px;max-width:100%;min-width:0;box-sizing:border-box}',
      // Placement. The host renders conversation.input.dock as the FIRST child of
      // the composer stack, so on an empty (hero) session the cards land above the
      // hero's own panels — and under dsh-claude-style's studio layout, whose rule
      // pins that column with `order:1; width:480px`, above the overview panel and
      // off the composer's left edge. Inside the stack the entries carry a flex
      // order (headline 0, workspace row 2, composer 3); taking order 3 puts the
      // row after the workspace row and before the composer in DOM order, and
      // width/max-width !important beat the studio rule at equal cost.
      '[data-slot="conversation.input.dock"] .dcp-dock{order:3!important;width:100%!important;max-width:none!important;box-sizing:border-box;min-width:0;flex:0 1 auto;padding:2px 16px 6px}',
      // The card shrinks instead of overflowing: the text cells carry the
      // min-width:0 that lets them ellipsise, the badge, the size line and the
      // action buttons are flex:none with nowrap so they stay whole and never
      // wrap their labels one letter per line.
      '.dcp-card{display:inline-flex;align-items:center;gap:8px;max-width:100%;min-width:0;flex:0 1 auto;overflow:hidden;background:var(--dcp-card,#fff);border:var(--dcp-border,1px solid rgba(120,120,120,.22));border-radius:var(--dcp-radius,8px);padding:5px 10px;font-size:12px;line-height:1.35;color:var(--dcp-label,#111);cursor:pointer;box-sizing:border-box}',
      '.dcp-card:hover{background:var(--dcp-hover,rgba(120,120,120,.07))}',
      '.dcp-badge{font-size:10px;font-weight:600;letter-spacing:.03em;padding:1px 6px;border-radius:9999px;background:var(--dcp-badgebg,rgba(120,120,120,.12));color:var(--dcp-accent,#247bbf);white-space:nowrap;flex:none}',
      '.dcp-badge.secret{background:var(--dcp-warnbg,rgba(201,130,29,.16));color:var(--dcp-accent,#c9821d)}',
      '.dcp-name{font-weight:600;flex:0 1 auto;min-width:0;max-width:46ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-meta{color:var(--dcp-label2,#555);white-space:nowrap;flex:none}',
      '.dcp-preview{color:var(--dcp-label2,#555);flex:0 1 auto;min-width:0;max-width:60ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-actions{display:inline-flex;gap:2px;align-items:center;flex:none}',
      // Icon-only actions: the host Button (ghost, small) carries the hover and
      // press styling, the Tooltip primitive the label. The fallbacks keep the
      // buttons usable when the primitives cannot be resolved.
      '.dcp-actions>span{display:inline-flex}',
      '.dcp-actions button{padding:0 6px}',
      '.dcp-icon{flex:none}',
      '.dcp-icon.dcp-danger:hover{color:var(--dcp-danger,#c0392b)}',
      '.dcp-actions button:hover{background:var(--dcp-hover,rgba(120,120,120,.12))}',
      '.dcp-path{flex:1 1 auto;min-width:0}',
      '.dcp-card-collapsed{display:inline-flex;align-items:center;gap:8px;max-width:100%;min-width:0;flex:0 1 auto;overflow:hidden;background:var(--dcp-card,#fff);border:var(--dcp-border,1px solid rgba(120,120,120,.22));border-radius:var(--dcp-radius,8px);padding:4px 10px;font-size:12px;color:var(--dcp-label,#111);cursor:pointer}',
      '.dcp-card-collapsed:hover{background:var(--dcp-hover,rgba(120,120,120,.07))}',
      // The viewer is a root overlay: sit above the app's own layers but below
      // nothing in DSH, following the host modal token when the theme declares one.
      '.dcp-overlay{position:fixed;inset:0;z-index:var(--dcp-overlay-z,2147480000);display:flex;justify-content:flex-end}',
      '.dcp-overlay::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.18)}',
      '.dcp-viewer{position:relative;width:min(560px,92vw);height:100%;box-sizing:border-box;background:var(--dcp-card,#fff);border-left:var(--dcp-border,1px solid rgba(120,120,120,.22));display:flex;flex-direction:column;box-shadow:-12px 0 30px rgba(0,0,0,.18)}',
      // Right-panel body (native/better faces): fills the pane column the host
      // seat gives us; reuses the viewer's head/editor/gutter classes.
      '.dcp-panel-root{height:100%;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;background:var(--dcp-card,#fff);color:var(--dcp-label,#111)}',
      '.dcp-panel-root .dcp-v-foot{border-top:var(--dcp-divider,1px solid rgba(120,120,120,.18));padding:8px 12px;display:flex;gap:8px;align-items:center}',
      '.dcp-panel-chip{font-size:12px;color:var(--dcp-label,#111)}',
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
      '.dcp-notice{font-size:11px;color:var(--dcp-label2,#666);padding:2px 8px;white-space:nowrap}',
      '.dcp-v-readonly{font-size:11px;color:var(--dcp-label2,#777);font-style:italic}',
      '.dcp-cos{background:var(--dcp-card,#fff);color:var(--dcp-label,#111)}',
      // Settings: the controls come from dsh-client-ui-primitives (Switch,
      // SegmentedControl, Button) so they carry the host's own styling and follow
      // both themes. What is left here is only layout — one control per row, the
      // label on its own line with the hint under it — plus the fallbacks used
      // when the primitives cannot be resolved. Everything stays .dcp- scoped.
      '.dcp-settings-toggles{display:flex;flex-direction:column;gap:2px;padding:2px 0}',
      '.dcp-settings-row{display:flex;align-items:flex-start;gap:12px;padding:8px 2px}',
      '.dcp-settings-row-col{display:flex;flex-direction:column;align-items:stretch;gap:6px;padding:10px 2px}',
      '.dcp-settings-row-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;cursor:pointer}',
      '.dcp-settings-row-label{font-size:13px;line-height:20px;color:var(--dcp-label,#111)}',
      '.dcp-settings-row-hint{font-size:12px;line-height:18px;color:var(--dcp-label2,#555)}',
      '.dcp-settings-row-switch{flex:none;margin-top:1px}',
      '.dcp-settings-segmented{align-self:flex-start}',
      // Fallbacks (primitives absent): our own switch and a plain select.
      '.dcp-switch{flex:none;width:36px;height:20px;padding:2px;position:relative;cursor:pointer;border:0;border-radius:999px;background:var(--dcp-chip,rgba(120,120,120,.3))}',
      '.dcp-switch:disabled{opacity:.5;cursor:default}',
      '.dcp-switch-knob{display:block;width:16px;height:16px;border-radius:50%;background:var(--dcp-card,#fff);transition:transform .15s ease}',
      '.dcp-switch-on{background:var(--dcp-run,#247bbf)}',
      '.dcp-switch-on .dcp-switch-knob{transform:translateX(16px)}',
      '.dcp-settings-select{font-size:13px;line-height:20px;padding:5px 8px;border-radius:var(--dcp-radius,6px);color:var(--dcp-label,#111);background:var(--dcp-card,#fff);border:1px solid var(--dcp-border,rgba(120,120,120,.28))}',
      // The save-folder row: the host field keeps its own label/input/hint stack,
      // the chooser button sits on the input row (its offset is measured, see
      // DcpSettingsDirField) so the two controls line up instead of floating.
      '.dcp-settings-dir{display:flex;align-items:flex-start;gap:8px;padding:2px 0}',
      '.dcp-settings-dir-field{flex:1;min-width:0}',
      '.dcp-settings-dir-action{flex:none}',
      '.dcp-settings-browse{font-size:13px;line-height:20px;padding:6px 12px;cursor:pointer;border-radius:var(--dcp-radius,6px);color:var(--dcp-label,#111);background:var(--dcp-chip,#f6f6f6);border:1px solid var(--dcp-border,rgba(120,120,120,.28))}',
      '.dcp-settings-browse:hover{background:var(--dcp-hover,rgba(120,120,120,.12))}',
      '.dcp-settings-browse:disabled{opacity:.5;cursor:default}',
      // ---- Rail vocabulary (Task 1): horizontally scrolling row of square
      // tiles with edge arrows. Every colour resolves through the --dcp-*
      // variables themeStyle() sets from the theme tokens, with the same
      // fallbacks the rest of the file uses. Selectors stay .dcp- scoped.
      '.dcp-rail-wrap{position:relative;display:flex;align-items:center;gap:2px;flex:0 1 auto;min-width:0;max-width:100%;box-sizing:border-box}',
      '.dcp-rail{display:flex;align-items:stretch;gap:8px;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;min-width:0;padding:2px;scroll-behavior:smooth}',
      '.dcp-rail::-webkit-scrollbar{display:none}',
      '.dcp-rail-arrow{flex:none;width:20px;height:28px;padding:0;border-radius:8px;cursor:pointer;font-size:13px;line-height:1;background:var(--dcp-card,#fff);border:var(--dcp-border,1px solid rgba(120,120,120,.22));color:var(--dcp-label2,#555)}',
      '.dcp-rail-arrow:hover{background:var(--dcp-hover,rgba(120,120,120,.12));color:var(--dcp-label,#111)}',
      // Square tile: type badge top-left, name + meta lines at the bottom,
      // corner tools (×, pencil for pastes) revealed on hover/focus.
      '.dcp-tile{position:relative;flex:none;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;width:78px;height:78px;box-sizing:border-box;padding:6px 8px;border-radius:var(--dcp-radius,10px);background:color-mix(in srgb, var(--dcp-label,#111) 6%, var(--dcp-card,#fff));border:1px solid color-mix(in srgb, var(--dcp-label,#111) 24%, transparent);cursor:pointer;overflow:hidden;transition:width .18s ease,height .18s ease,border-radius .18s ease,padding .18s ease}',
      '.dcp-tile:hover,.dcp-tile:focus-visible{background:var(--dcp-hover,rgba(120,120,120,.07))}',
      '.dcp-tile-badge{position:absolute;top:4px;left:4px;height:11px;line-height:11px;box-sizing:border-box;font-size:7.5px;font-weight:700;letter-spacing:.03em;padding:0 3px;border-radius:3px;background:var(--dcp-badgebg,rgba(120,120,120,.12));color:var(--dcp-accent,#247bbf);white-space:nowrap}',
      '.dcp-tile-badge.secret{background:var(--dcp-warnbg,rgba(201,130,29,.16));color:var(--dcp-accent,#c9821d)}',
      '.dcp-tile-tools{position:absolute;top:4px;right:4px;display:flex;gap:2px;opacity:0;transition:opacity .12s ease}',
      '.dcp-tile:hover .dcp-tile-tools,.dcp-tile:focus-within .dcp-tile-tools{opacity:1}',
      '.dcp-tile-x,.dcp-tile-pencil{width:18px;height:18px;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;cursor:pointer;font-size:12px;line-height:1;background:var(--dcp-chip,#f6f6f6);border:var(--dcp-border,1px solid rgba(120,120,120,.22));color:var(--dcp-label,#111)}',
      '.dcp-tile-x:hover{color:var(--dcp-danger,#c0392b)}',
      '.dcp-tile-pencil:hover{color:var(--dcp-run,#247bbf)}',
      '.dcp-tile-name{font-size:11px;font-weight:600;color:var(--dcp-label,#111);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dcp-tile-meta{font-size:10px;color:var(--dcp-label2,#555);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      // Rail-wide shape mode: while any preview-bearing tile (image) is in the
      // rail every tile renders square (claude-style); with none left the whole
      // rail switches to compact row chips. The attribute lives on the rail so
      // one flag flips every tile together, and the size transition below makes
      // the switch animate instead of jump.
      '.dcp-rail[data-dcp-compact] .dcp-tile-doc{width:auto;min-width:84px;max-width:240px;height:26px;flex-direction:row;align-items:center;gap:5px;padding:0 8px}',
      '.dcp-rail[data-dcp-compact] .dcp-tile-doc .dcp-tile-badge{position:static;order:1;flex:none}',
      '.dcp-rail[data-dcp-compact] .dcp-tile-doc .dcp-tile-name{order:2;flex:1 1 auto;min-width:0}',
      '.dcp-rail[data-dcp-compact] .dcp-tile-doc .dcp-tile-tools{position:static;top:auto;right:auto;order:3;flex:none}',
      '.dcp-rail[data-dcp-compact] .dcp-tile-doc .dcp-tile-meta{display:none}',
      '.dcp-rail[data-dcp-compact] .dcp-tile-doc .dcp-tile-progress{left:8px;right:8px;bottom:3px}',
      '.dcp-undo{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;margin-left:6px;padding:0;border-radius:8px;cursor:pointer;font-size:13px;line-height:1;background:var(--dcp-chip,#f6f6f6);border:var(--dcp-border,1px solid rgba(120,120,120,.22));color:var(--dcp-label2,#555)}',
      '.dcp-undo:hover{background:var(--dcp-hover,rgba(120,120,120,.12));color:var(--dcp-label,#111)}',
      // ---- host-attachment seat (Task 1 seat change) ------------------
      // The rail renders INSIDE [data-composer-card] at
      // conversation.input.attachments; the host's own row lived there with
      // the same pull-back, so the card's flex column keeps its rhythm.
      '[data-slot="conversation.input.attachments"] .dcp-dock{width:100%!important;max-width:none!important;box-sizing:border-box;min-width:0;flex:0 1 auto;padding:2px 10px 0;margin-bottom:-6px}',
      // ---- Task 9: fused rail strip ----
      // When the probe finds a bordered surface the dock becomes that
      // panel's top strip: the surface's own background, its radius on the
      // top corners, a 1px line on top/left/right and none below. The
      // attributes and variables come from the dock itself (data-dcp-fused,
      // --dcp-fuse-*), never from host class names.
      '.dcp-dock[data-dcp-fused]{background:var(--dcp-fuse-bg);border-top:1px solid var(--dcp-fuse-line);border-left:1px solid var(--dcp-fuse-line);border-right:1px solid var(--dcp-fuse-line);border-bottom:0;border-radius:var(--dcp-fuse-radius) var(--dcp-fuse-radius) 0 0;box-sizing:border-box}',
      // Seam closing, pure CSS, no host DOM mutation. Shape (a): the input
      // panel is a following sibling of the dock (hosts whose seat wrapper
      // generates no box) — the specced sibling rule. Shape (b): the seat
      // wrapper nests the dock (display:contents here) so the sibling rule
      // cannot match; the :has() variant reaches the input panel through the
      // composer card with attribute selectors only. Both drop the panel's
      // top line and pull it up under the dock so one outline remains.
      '.dcp-dock[data-dcp-fused] ~ *:has([data-composer-input]){border-top-width:0;border-top-left-radius:0;border-top-right-radius:0;margin-top:-1px}',
      '[data-composer-card]:has(.dcp-dock[data-dcp-fused]) [data-input-scroll]{border-top-width:0;border-top-left-radius:0;border-top-right-radius:0;margin-top:-1px}',
      // claude-style wraps the composer in its own card; the dock and the card
      // share a stack ancestor, so scope the seam removal through :has() there
      // (the card carries data-dsh-claude-holds, not data-composer-card).
      ':is([class*="composerStack"]):has(.dcp-dock[data-dcp-fused]) [data-input-scroll]{border-top-width:0;border-top-left-radius:0;border-top-right-radius:0;margin-top:-1px}',
      // Host draft attachments in tile vocabulary: image thumbnails fill the
      // square (host ComposerAttachments behaviour), file tiles carry the
      // paste tile's badge/name/meta lines with the host upload states.
      '.dcp-tile-imgwrap{padding:0;cursor:default}',
      '.dcp-tile-imgbtn{position:relative;display:block;width:100%;height:100%;padding:0;border:0;border-radius:inherit;background:transparent;cursor:zoom-in;overflow:hidden;color:inherit}',
      '.dcp-tile-imgbtn img{display:block;width:100%;height:100%;object-fit:cover}',
      '.dcp-tile-imgbtn-fail{cursor:pointer}',
      '.dcp-tile-imgbtn-fail img{opacity:.4}',
      '.dcp-tile-imgbtn-refused{cursor:default}',
      '.dcp-tile-fail{border-color:var(--dcp-danger,#c0392b)}',
      '.dcp-tile-fail .dcp-tile-meta{color:var(--dcp-danger,#c0392b)}',
      '.dcp-tile-failglyph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:16px;font-weight:700;color:var(--dcp-danger,#c0392b)}',
      '.dcp-tile-progress{position:absolute;left:6px;right:6px;bottom:4px;overflow:hidden;height:2px;border-radius:1px;background:var(--dcp-chip,rgba(120,120,120,.3));pointer-events:none}',
      '.dcp-tile-progress-bar{display:block;width:35%;height:100%;border-radius:inherit;background:var(--dcp-run,#247bbf);animation:dcp-progress 1.2s ease-in-out infinite alternate}',
      '.dcp-tile-progress-bar[style]{animation:none}',
      '@keyframes dcp-progress{from{transform:translateX(-70%)}to{transform:translateX(220%)}}',
      '@media (prefers-reduced-motion: reduce){.dcp-tile-progress-bar{animation:none}.dcp-tile{transition:none}}',
      // Drop invitation: full-viewport, pointer-events none so drag targeting
      // stays on the page and the enter/leave count stays balanced (host
      // DropOverlay behaviour, .dcp- scoped; no illustration — its SVG fills
      // are hardcoded hex, which this file never writes).
      '.dcp-drop-mask{position:fixed;inset:0;z-index:var(--dcp-drop-z,2147480000);display:flex;align-items:center;justify-content:center;pointer-events:none;background:rgba(0,0,0,.18);backdrop-filter:blur(6px)}',
      '.dcp-drop-card{display:flex;flex-direction:column;align-items:center;gap:8px;max-width:min(420px,80vw);padding:18px 26px;border-radius:var(--dcp-radius,10px);background:var(--dcp-card,#fff);border:var(--dcp-border,1px solid rgba(120,120,120,.22));box-shadow:0 12px 30px rgba(0,0,0,.18)}',
      '.dcp-drop-title{font-size:14px;font-weight:600;color:var(--dcp-label,#111);text-align:center}',
      '.dcp-drop-desc{font-size:12px;color:var(--dcp-label2,#555);text-align:center}',
    ].join('\n');

    // ui-plugin.md: "Register styles, timers, listeners and other resources
    // inside apply with ctx.effect/ctx.on and return their cleanup functions."
    // One tag per page load, removed with the plugin — the same shape the host's
    // own client packages use (data-plugin / data-plugin-css).
    function injectStyles() {
      if (typeof document === 'undefined' || !document.head) return () => {};
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-clean-paste';
      tag.dataset.pluginCss = 'dsh-clean-paste/styles';
      tag.textContent = CSS;
      document.head.appendChild(tag);
      return () => { try { tag.remove(); } catch (e) { /* already gone */ } };
    }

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

    // ---- attachments-seat liveness ------------------------------------
    // The rail lives INSIDE the composer card at conversation.input.attachments
    // (DcpAttachmentsRail registers there at priority -1, shadowing the host's
    // own row which renders at the default priority). conversation.input.dock
    // stays registered as the FALLBACK seat: it renders only while the
    // attachments seat is not live with owner props, so the feature never dies
    // if the host changes that seat's shape.
    let seatLive = false;
    let seatLiveVersion = 0;
    const seatSubs = new Set();
    function setSeatLive(v) {
      const next = !!v;
      if (seatLive === next) return;
      seatLive = next;
      seatLiveVersion++;
      for (const f of seatSubs) f();
    }
    const subSeatLive = (fn) => { seatSubs.add(fn); return () => seatSubs.delete(fn); };
    const getSeatLiveVersion = () => seatLiveVersion;

    // ---------------- single-owner draft (Task 1) ----------------
    // ONE owner per draft: the tile list (localStorage `dcp:cards:<sessionId>`),
    // the composer mentions and the staged files change together, through the
    // four operations below (plus the rename the viewer needs). No surface —
    // dock, viewer or paste guard — mutates tiles, mentions or files directly.
    const owner = {
      activeSid: '',
      controllers: new Map(),  // normSid -> { getDraft(), setDraft(text) | null }
      lastDrafts: new Map(),   // normSid -> latest draft seen from the guard
      prevDrafts: new Map(),   // normSid -> draft as seen before the latest change
      rawSids: new Map(),      // normSid -> the raw session id the surfaces use
      undoStacks: new Map(),   // normSid -> undo entry[] (in-memory; undo does not survive a reload)
      addFiles: new Map(),     // normSid -> { onAddFiles(files, dirs), readFileDrag } from the seat owner props
      busy: 0,
    };
    let reconcileTimer = null;

    const TILE_COPY = {
      en: {
        remove: 'Remove', convert: 'Convert to inline text', open: 'Open viewer',
        undo: 'Undo', lines: 'lines', scrollLeft: 'Scroll left', scrollRight: 'Scroll right',
        rail: 'Staged files',
        uploading: 'Uploading…', uploadFailed: 'Upload failed', retryUpload: 'Retry upload',
        dropTitle: 'Drop files to attach them to the message', dropBlocked: 'Files cannot be dropped here',
        panelTitle: 'Clean paste', panelReadonly: 'read-only preview', panelAutosave: 'autosave on edit',
        panelSaved: 'saved', panelLoading: 'loading…', panelError: 'error: ',
        tooLarge: 'Paste over the size limit — kept inline.', stageFailed: 'Could not stage the paste — kept inline.',
        panelHostManaged: "Managed by DSH's attachment store — open it from the message.",
      },
      zh: {
        remove: '移除', convert: '转为行内文本', open: '打开查看器',
        undo: '撤销', lines: '行', scrollLeft: '向左滚动', scrollRight: '向右滚动',
        rail: '已暂存的文件',
        uploading: '上传中…', uploadFailed: '上传失败', retryUpload: '重试上传',
        dropTitle: '拖放文件以添加到消息', dropBlocked: '此处不能拖放文件',
        panelTitle: '整洁粘贴', panelReadonly: '只读预览', panelAutosave: '编辑自动保存',
        panelSaved: '已保存', panelLoading: '加载中…', panelError: '错误：',
        tooLarge: '粘贴超出大小限制——已保持内联。', stageFailed: '无法暂存该粘贴——已保持内联。',
        panelHostManaged: '由 DSH 附件库管理——请在消息中打开。',
      },
    };

    function ownerAttach(sid) { owner.activeSid = String(sid || ''); }
    function ownerRegister(sid, ctrl) {
      const k = normSid(sid);
      owner.rawSids.set(k, String(sid || ''));
      owner.controllers.set(k, ctrl);
    }
    function ownerUnregister(sid) { owner.controllers.delete(normSid(sid)); }
    // Lookup falls back to the default controller (key ''): the hero composer
    // mounts guards whose slot props carry no session id, and the tiles there
    // are keyed by the DOM-derived id instead.
    function ownerController(sid) {
      const k = normSid(sid);
      return owner.controllers.get(k) || owner.controllers.get('') || null;
    }
    // The attachments seat is the only surface that receives the seat owner
    // prop onAddFiles, so it publishes it here and the paste guard (which
    // registers into conversation.input.left instead) can hand image files to
    // DSH's own pipeline through the same documented entry the host uses.
    function ownerPublishAddFiles(sid, onAddFiles, readFileDrag) {
      const k = normSid(sid);
      if (typeof onAddFiles !== 'function') { owner.addFiles.delete(k); return; }
      owner.addFiles.set(k, { onAddFiles, readFileDrag: typeof readFileDrag === 'function' ? readFileDrag : null });
    }
    function ownerAddFilesFor(sid) {
      return owner.addFiles.get(normSid(sid)) || owner.addFiles.get('') || null;
    }
    function ownerSidOf() { return owner.activeSid; }
    function ownerTiles(sid) {
      return loadCards(sid).map((c) => Object.assign({}, c, { kind: tileKindOf(c) }));
    }
    function ownerDropTiles(sid, names) {
      const drop = new Set(names);
      persistCards(sid, loadCards(sid).filter((c) => !drop.has(c.name)));
    }
    function closeViewerFor(name) {
      const v = _store.viewer;
      if (v && v.file && v.file.name === name) setStore({ viewer: null });
    }
    // ---------------- right-panel document faces (task 4) ----------------
    // Faces, feature-detected in apply(), never assumed:
    //   native  @deepseek-ai/dsh-client-ui-sidebar-right — ctx.sidebarRightTabs
    //           .register + ctx.sidebarRight.openTab, body rendered in the keyed
    //           seat sidebar.right.pane.tab under the tab type's id;
    //   better  ctx.get('betterSidebar')?.registerTab (present on profiles that
    //           install the better-sidebar plugin);
    //   overlay the existing shell.overlay slide-over (DcpViewer) — the last
    //           fallback, and still the home of image previews and the
    //           read-only sent-history cards.
    const PANEL_TAB_ID = 'dsh-clean-paste-doc';
    const PANEL_KIND = 'dcp-doc';
    const PANEL_ADDR = 'dsh-resource://dcp-doc';
    let panelFace = 'overlay';
    let panelTabDisposer = null;
    let betterPanel = null;
    let panelOpenName = null;
    // Set by DcpPanelBody on every render: openPanel uses it to notice when the
    // host created the tab but left the pane on another tab (observed under
    // dsh-claude-style's home panel) and a reuse-open activates it.
    let panelBodyRenderedAt = 0;
    // The pane-body seat does not always hand back navigation params (observed:
    // useTabInfo() resolves with an empty navigation), so openPanel caches the
    // params it passed under the tile name and DcpPanelBody falls back to it.
    const panelParamsCache = new Map();
    // Resolved face calls, captured at detection: the cordis client ctx proxies
    // service properties ("cannot get property X without inject"), so direct
    // property reads throw — ctx.get(name) is the safe probe and the captured
    // call keeps openPanel free of property access on the live ctx.
    let panelNativeOpen = null;
    let panelBetterOpen = null;
    // Disposer handle for whatever the winning face registration returned;
    // apply()'s teardown drains it alongside its own cleanups list.
    const panelCleanups = [];
    function panelIsImage(tile) {
      return !!tile && (tile.kind === TILE_KINDS.image || (tile.mime || '').indexOf('image/') === 0);
    }
    function panelParams(tile, sid) {
      // Paste tiles carry their text in memory: seed the panel editor from it
      // so opening never depends on the host /read round-trip (the staged
      // file stays the source of truth for saves and converts).
      return { path: tile.rel, name: tile.name, bytes: tile.bytes || 0, tileKind: tile.kind || tileKindOf(tile), sessionId: String(sid || ''), text: typeof tile.text === 'string' ? tile.text : '' };
    }
    // openPanel(tile, sid): document tiles open in the right panel on the
    // active face; image tiles keep today's viewer/preview; documents fall
    // back to the slide-over when neither panel face exists.
    function openPanel(tile, sid) {
      if (!tile) return;
      try { (window.__dcpOpens = window.__dcpOpens || []).push({ name: tile.name, face: panelFace, kind: tile.kind || tileKindOf(tile), inst: INST }); } catch {}
      try { window.__dcpProbe = { face: panelFace, native: typeof panelNativeOpen, better: typeof panelBetterOpen, before: _store.viewer || null }; } catch {}
      if (panelIsImage(tile)) { setStore({ viewer: { sessionId: String(sid || ownerSidOf()), file: tile, readOnly: false } }); return; }
      const params = panelParams(tile, sid);
      if (panelFace === 'overlay') {
        try { setupPanelFaces(); } catch (e) { console.warn('[dcp] lazy panel face setup threw: ' + (e && e.message)); }
      }
      panelOpenName = tile.name;
      panelParamsCache.set(tile.name, params);
      panelBodyRenderedAt = 0;
      // Host-uploaded files have no staged text to edit; the pane seats park on
      // claude style's home panel for them, so they open read-only in the
      // right-docked viewer instead of fighting the seat.
      if (!params.path && (tile.kind || tileKindOf(tile)) !== TILE_KINDS.paste) {
        setStore({ viewer: { sessionId: params.sessionId, file: tile, readOnly: true } });
        if (window.__dcpProbe) window.__dcpProbe.after = 'overlay-hostfile';
        return;
      }
      // DeepSeek's own right bar first, better-sidebar second, slide-over last.
      // The native seat carries params through useTabInfo().tab.navigation
      // (verified live: tabKeys include navigation, nav.params arrives whole).
      if (panelFace === 'native' && typeof panelNativeOpen === 'function') {
        const address = PANEL_ADDR + '/' + encodeURIComponent(params.sessionId || '') + '/' + encodeURIComponent(params.file || 'view');
        try {
          panelNativeOpen(address, { params: params, replaceTab: true });
          if (window.__dcpProbe) window.__dcpProbe.after = 'native-open';
          // The host can create the tab without activating it (the pane stays
          // on claude-style's home panel); a reuse-open activates an existing
          // tab, so retry once when our body never rendered.
          setTimeout(() => {
            if (panelBodyRenderedAt !== 0) return;
            try { panelNativeOpen(address, { params: params }); } catch (e) { console.warn('[dcp] native panel retry failed: ' + (e && e.message)); }
            setTimeout(() => {
              if (panelBodyRenderedAt !== 0) return;
              // Still no body: the pane is parked on another surface (claude
              // style's home panel). Fall back to the right-docked viewer.
              setStore({ viewer: { sessionId: params.sessionId, file: tile, readOnly: (tile.kind || tileKindOf(tile)) !== TILE_KINDS.paste } });
            }, 900);
          }, 1200);
          return;
        } catch (e) { console.warn('[dcp] native panel open failed: ' + (e && e.message)); }
      }
      if (panelFace === 'better' && typeof panelBetterOpen === 'function') {
        try { panelBetterOpen({ sessionId: params.sessionId, kind: PANEL_TAB_ID, params: params, revealIfOpened: true }); if (window.__dcpProbe) window.__dcpProbe.after = 'better-open'; return; } catch (e) { console.warn('[dcp] better-sidebar panel open failed: ' + (e && e.message)); }
      }
      setStore({ viewer: { sessionId: params.sessionId, file: tile, readOnly: (tile.kind || tileKindOf(tile)) !== TILE_KINDS.paste } });
      if (window.__dcpProbe) window.__dcpProbe.after = 'overlay-set';
    }
    // closePanel(): external close request. The overlay face closes its
    // viewer; native/better tabs close themselves from their body when the
    // tile dies (DcpPanelBody), and the tab chip's own × closes them otherwise.
    function closePanel() {
      panelOpenName = null;
      setStore({ viewer: null });
    }
    // Service resolution helpers. The cordis client ctx proxies service
    // properties: reading one that is not in this plugin's inject list throws
    // ("cannot get property X without inject"), and adding optional services to
    // inject would stall the whole plugin where they are missing. ctx.get is
    // the safe probe; reflect.get(name, false) is the second chance; the
    // property read itself is the last, wrapped because it throws when the
    // service is absent from this fiber.
    function probeService(name) {
      const c = HOST_CTX;
      if (!c) return null;
      try { if (typeof c.get === 'function') { const v = c.get(name); if (v) return v; } } catch {}
      try { if (c.reflect && typeof c.reflect.get === 'function') { const v = c.reflect.get(name, false); if (v) return v; } } catch {}
      try { return c[name] || null; } catch { return null; }
    }
    // Detect the panel faces in priority order and register what the winning
    // face needs. Returns true when a face won; false leaves the slide-over.
    function setupPanelFaces() {
      if (panelFace !== 'overlay') return true;
      const srTabs = probeService('sidebarRightTabs');
      const srOpen = probeService('sidebarRight');
      if (srTabs && typeof srTabs.register === 'function' && srOpen && typeof srOpen.openTab === 'function') {
        panelFace = 'native';
        // The host's right bar is resource-address driven (ui-plan @37994538:
        // register({ id, kind, patterns, canOpen, title }) then
        // sidebarRight.openResource(address, { params })); openTab(kind) only
        // resolves kinds the host registered with patterns.
        panelNativeOpen = (address, opts) => srOpen.openResource(address, opts);
        try {
          // title MUST be a function: the host's openTab invokes
          // definition.title(address) when creating the tab; a string title
          // throws "definition.title is not a function" and the open silently
          // falls back to the slide-over.
          reapplySafe('panelTabs', () => srTabs.register({ id: PANEL_TAB_ID, kind: PANEL_KIND, patterns: [PANEL_ADDR + '/**'], canOpen: () => true, title: () => PANEL_TAB_ID, keepMounted: false }), panelCleanups);
        } catch (e) { console.warn('[dcp] sidebarRightTabs.register threw: ' + (e && e.message)); }
        try {
          HOST_CTX.slots.inject('sidebar.right.pane.tab', () => HOST_CTX.slots.register({
            name: 'sidebar.right.pane.tab', key: PANEL_TAB_ID, locale: 'dcp-tiles',
          }, DcpPanelBody));
          HOST_CTX.slots.inject('sidebar.right.pane.tab.title', () => HOST_CTX.slots.register({
            name: 'sidebar.right.pane.tab.title', key: PANEL_TAB_ID, locale: 'dcp-tiles',
          }, DcpPanelTitle));
        } catch (e) { console.warn('[dcp] panel body seat inject threw: ' + (e && e.message)); }
        return true;
      }
      const bs = probeService('betterSidebar');
      if (bs && typeof bs.registerTab === 'function') {
        panelFace = 'better';
        betterPanel = bs;
        panelBetterOpen = (desc) => bs.openTab(desc);
        try {
          reapplySafe('betterTab', () => bs.registerTab({ id: PANEL_TAB_ID, title: PANEL_TAB_ID, component: DcpPanelBody, dedupeKey: () => PANEL_TAB_ID }), panelCleanups);
        } catch (e) { console.warn('[dcp] betterSidebar.registerTab threw: ' + (e && e.message)); }
        return true;
      }
      return false;
    }
    // Undo entries are transient: each expires UNDO_TTL_MS after its push so an
    // orphan ↺ strip (dock mounted with zero tiles) never outlives the mistake
    // it undoes. The timer is cleared when undo pops the entry itself.
    const UNDO_TTL_MS = 30000;
    function pushUndo(sid, entry) {
      const k = normSid(sid);
      const st = owner.undoStacks.get(k) || [];
      st.push(entry);
      owner.undoStacks.set(k, st);
      entry.undoTimer = setTimeout(() => {
        const cur = owner.undoStacks.get(k);
        if (!cur) return;
        const i = cur.indexOf(entry);
        if (i === -1) return; // popped by undo already
        cur.splice(i, 1);
        if (!cur.length) owner.undoStacks.delete(k);
        cardsVersion++;
        for (const f of cardsSubs) f();
      }, UNDO_TTL_MS);
    }
    function undoDepth(sid) { const st = owner.undoStacks.get(normSid(sid)); return st ? st.length : 0; }

    // ---- draft access -------------------------------------------------
    // The guard (conversation.input.left) registers the live draft access per
    // session. One setDraft per operation: batched, never per tile.
    function setDraftText(sid, text) {
      const ctrl = ownerController(sid);
      if (ctrl && typeof ctrl.setDraft === 'function') { ctrl.setDraft(text); return true; }
      return false;
    }
    function getDraftText(sid) {
      const ctrl = ownerController(sid);
      if (ctrl && typeof ctrl.getDraft === 'function') return String(ctrl.getDraft() || '');
      return null;
    }
    // Insert text at the caret through the official draft API (mirrors
    // insertDraftText) or fall back to the DOM path when no controller exists.
    function insertAtCaretOrDom(sid, text) {
      const ctrl = ownerController(sid);
      const composerEl = findComposerEl(sid);
      if (ctrl && typeof ctrl.setDraft === 'function') {
        insertAtComposer(composerEl, ctrl.setDraft, getDraftText(sid) || '', text);
        return;
      }
      insertIntoComposer(text, composerEl);
    }

    // ---- file content capture / re-stage ------------------------------
    async function captureContent(sid, tile) {
      try {
        const r = await readBack(sid, tile.name);
        if (typeof r.imageBase64 === 'string') return { dataBase64: r.imageBase64, mime: r.mime || tile.mime || 'image/png' };
        return { text: r.text || '' };
      } catch { return null; }
    }
    async function restageContent(sid, tile, content) {
      if (!content) return null;
      try {
        if (typeof content.text === 'string') {
          const r = await api('POST', '/save', { sessionId: sid, text: content.text, name: tile.name, overwrite: true });
          if (!r.ok) return null;
          return {
            name: r.filename, rel: r.rel, bytes: r.bytes, lines: r.lines,
            mime: tile.mime || 'text/plain', secret: !!tile.secret, preview: tile.preview || '',
            kind: TILE_KINDS.paste,
          };
        }
        if (typeof content.dataBase64 === 'string') {
          const r = await api('POST', '/save-image', { sessionId: sid, name: tile.name, mime: content.mime || 'image/png', dataBase64: content.dataBase64 });
          if (!r.ok) return null;
          return { name: r.filename, rel: r.rel, bytes: r.bytes, lines: 0, mime: content.mime || 'image/png', secret: false, kind: TILE_KINDS.image };
        }
      } catch {}
      return null;
    }

    // ---- the four owner operations ------------------------------------
    // remove: drop tile + drop its mention + delete the staged file (unless
    // kept) + push an undo entry.
    async function ownerRemove(tile, opts) {
      if (!tile) return;
      const sid = (opts && opts.sid) || ownerSidOf();
      const deleteFile = !(opts && opts.deleteFile === false);
      owner.busy++;
      try {
        const kind = tileKindOf(tile);
        const content = deleteFile ? await captureContent(sid, tile) : null;
        const draft = getDraftText(sid);
        if (draft !== null) {
          const res = removeMentionFromText(draft, mentionFor(tile.rel));
          if (res.found) setDraftText(sid, res.text);
        }
        if (deleteFile) await removeFile(sid, tile.name);
        ownerDropTiles(sid, [tile.name]);
        pushUndo(sid, { type: 'remove', tile: Object.assign({}, tile, { kind }), content, mention: mentionFor(tile.rel) });
        closeViewerFor(tile.name);
      } finally { owner.busy--; }
    }

    // undo: pop the newest entry and restore tile + mention + file. A 'clear'
    // entry restores its whole batch in order.
    async function ownerUndo() {
      const sid = ownerSidOf();
      const k = normSid(sid);
      const st = owner.undoStacks.get(k);
      if (!st || !st.length) return;
      owner.busy++;
      try {
        const entry = st.pop();
        if (entry && entry.undoTimer) clearTimeout(entry.undoTimer);
        if (!st.length) owner.undoStacks.delete(k);
        const items = entry.type === 'clear' && Array.isArray(entry.items) ? entry.items : [entry];
        const cards = loadCards(sid);
        const mentions = [];
        for (const it of items) {
          let rec = it.content ? await restageContent(sid, it.tile, it.content) : null;
          if (!rec) rec = Object.assign({}, it.tile); // content unavailable: restore the tile record as-is
          if (!cards.some((c) => c.name === rec.name)) cards.push(rec);
          mentions.push(mentionFor(rec.rel));
        }
        persistCards(sid, cards);
        // One setDraft for the whole batch.
        const ctrl = ownerController(sid);
        if (ctrl && typeof ctrl.setDraft === 'function') {
          const base = getDraftText(sid) || '';
          const composerEl = findComposerEl(sid);
          const caretRaw = readComposerSelection(composerEl);
          const caret = caretRaw !== null && caretOffsetsAlign(composerEl, base) ? caretRaw : null;
          if (caret === null) setDraftText(sid, base === '' ? mentions.join('\n') : base + '\n' + mentions.join('\n'));
          else {
            const before = base.slice(0, caret.start);
            const after = base.slice(caret.end);
            const lead = before === '' || before.slice(-1) === '\n' ? '' : '\n';
            const tail = after === '' || after.slice(0, 1) === '\n' ? '' : '\n';
            const inserted = lead + mentions.join('\n') + tail;
            setDraftText(sid, before + inserted + after);
            restoreComposerCaret(composerEl, caret.start + inserted.length);
          }
        } else {
          for (const m of mentions) insertIntoComposer(m, findComposerEl(sid));
        }
      } finally { owner.busy--; }
    }

    // clear: remove every tile, deleting each staged file, as ONE undo entry
    // so a single undo() restores the whole stack in order.
    async function ownerClear() {
      const sid = ownerSidOf();
      const tiles = ownerTiles(sid);
      if (!tiles.length) return;
      owner.busy++;
      try {
        // All mentions out in ONE setDraft.
        const draft = getDraftText(sid);
        if (draft !== null) {
          let text = draft;
          let changed = false;
          for (const t of tiles) {
            const res = removeMentionFromText(text, mentionFor(t.rel));
            if (res.found) { text = res.text; changed = true; }
          }
          if (changed) setDraftText(sid, text);
        }
        const items = [];
        for (const t of tiles) {
          const content = await captureContent(sid, t);
          await removeFile(sid, t.name);
          items.push({ tile: t, content, mention: mentionFor(t.rel) });
        }
        persistCards(sid, []);
        pushUndo(sid, { type: 'clear', items });
        for (const t of tiles) closeViewerFor(t.name);
      } finally { owner.busy--; }
    }

    // convert (pencil): tile + mention + file gone, original text present in
    // the composer AT THE PLACE the mention was — one setDraft, one caret
    // placement. Atomic and one-way: no undo entry.
    async function ownerConvert(tile) {
      if (!tile) return;
      const sid = ownerSidOf();
      owner.busy++;
      try {
        let text = typeof tile.text === 'string' ? tile.text : '';
        if (!text) { try { const r = await readBack(sid, tile.name); text = r.text || ''; } catch {} }
        const mention = mentionFor(tile.rel);
        const composerEl = findComposerEl(sid);
        const draft = getDraftText(sid);
        let caretAt = -1;
        if (draft !== null) {
          const res = removeMentionFromText(draft, mention);
          if (res.found) {
            setDraftText(sid, res.text.slice(0, res.pos) + text + res.text.slice(res.pos));
            caretAt = res.pos + text.length;
          } else {
            insertAtComposer(composerEl, (ownerController(sid) || {}).setDraft, draft, text);
          }
        } else {
          insertIntoComposer(text, composerEl);
          if (SETTINGS.debug) console.warn('[dcp] convert without a draft controller; the mention stays in the draft');
        }
        if (caretAt >= 0) restoreComposerCaret(composerEl, caretAt);
        await removeFile(sid, tile.name);
        ownerDropTiles(sid, [tile.name]);
        closeViewerFor(tile.name);
      } finally { owner.busy--; }
    }

    // Rename the viewer needs: the tile, its file AND its mention move together
    // (fifth owner-routed operation; the four listed above stay the public set).
    async function ownerRenameTile(tile, newName) {
      if (!tile || !newName) return null;
      const sid = ownerSidOf();
      const r = await renameFile(sid, tile.name, newName); // throws on failure
      const updated = Object.assign({}, tile, { name: r.filename, rel: r.rel, kind: tileKindOf(Object.assign({}, tile, { name: r.filename })) });
      const draft = getDraftText(sid);
      if (draft !== null) {
        const oldM = mentionFor(tile.rel);
        const newM = mentionFor(r.rel);
        const idx = draft.indexOf(oldM);
        if (idx >= 0) setDraftText(sid, draft.slice(0, idx) + newM + draft.slice(idx + oldM.length));
      }
      const cards = loadCards(sid);
      persistCards(sid, cards.map((c) => (c.name === tile.name ? Object.assign({}, c, updated) : c)));
      const v = _store.viewer;
      if (v && v.file && v.file.name === tile.name) setStore({ viewer: { sessionId: v.sessionId, file: updated, readOnly: !!v.readOnly } });
      return updated;
    }

    // ---- mention → tile reconciliation --------------------------------
    // The guard notes every draft it sees; when a mention disappears from a
    // NON-EMPTY draft (it was in the previous one), the user deleted it on
    // purpose: the owner drops the tile and its file on the next tick. An
    // EMPTY current draft is ambiguous — it is both "message sent" (the sent
    // message still references the staged files, so they must survive) and
    // "user cleared the draft" — so reconciliation never fires on it; the
    // explicit × and the clear operation cover that case.
    function ownerNoteDraft(sid, draft) {
      const k = normSid(sid);
      owner.rawSids.set(k, String(sid || ''));
      const prev = owner.lastDrafts.has(k) ? owner.lastDrafts.get(k) : '';
      owner.prevDrafts.set(k, prev);
      owner.lastDrafts.set(k, String(draft || ''));
      if (reconcileTimer) clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => { reconcileTimer = null; runReconcile(k); }, 400);
    }
    async function runReconcile(k) {
      try {
        if (owner.busy > 0) { scheduleReconcile(k); return; }
        const prev = owner.prevDrafts.get(k) || '';
        const cur = owner.lastDrafts.get(k) || '';
        if (!cur.trim() || !prev.trim()) return;
        const sid = owner.rawSids.get(k) || k;
        const tiles = loadCards(sid);
        if (!tiles.length) return;
        const gone = [];
        for (const t of tiles) {
          const kind = tileKindOf(t);
          if (kind !== TILE_KINDS.paste && kind !== TILE_KINDS.image) continue;
          const m = mentionFor(t.rel);
          if (prev.indexOf(m) !== -1 && cur.indexOf(m) === -1) gone.push(t.name);
        }
        if (!gone.length) return;
        for (const name of gone) { try { await removeFile(sid, name); } catch {} }
        const drop = new Set(gone);
        persistCards(sid, loadCards(sid).filter((c) => !drop.has(c.name)));
        for (const name of gone) closeViewerFor(name);
      } catch {}
    }
    function scheduleReconcile(k) {
      if (reconcileTimer) clearTimeout(reconcileTimer);
      reconcileTimer = setTimeout(() => { reconcileTimer = null; runReconcile(k); }, 400);
    }

    // The paste path commits through the owner too: mention insert + tile push
    // in one step. The draft base is read LIVE from the controller, not from
    // ctxOpts.draft: rapid consecutive pastes each capture the event-time
    // draft, which is stale by the time staging finishes — splicing onto it
    // would clobber the mention an earlier paste already inserted, and the
    // reconciliation tick would then drop THAT paste's tile and file.
    async function ownerAddTile(sid, record, ctxOpts) {
      const rec = Object.assign({ kind: tileKindOf(record) }, record);
      const mention = mentionFor(rec.rel);
      const live = getDraftText(sid);
      const base = typeof live === 'string' ? live
        : (ctxOpts && typeof ctxOpts.draft === 'string' ? ctxOpts.draft : '');
      if (ctxOpts && typeof ctxOpts.setDraft === 'function') {
        insertAtComposer(ctxOpts.composerEl, ctxOpts.setDraft, base, mention);
      } else {
        insertAtCaretOrDom(sid, mention);
      }
      const cards = loadCards(sid);
      if (!cards.some((c) => c.name === rec.name)) cards.push(rec);
      persistCards(sid, cards);
    }

    // ---------------- viewer store ----------------
    let _store = { viewer: null, notice: null };
    const _subs = new Set();
    function setStore(patch) { _store = Object.assign({}, _store, patch); for (const f of _subs) f(); }
    const subscribeStore = (fn) => { _subs.add(fn); return () => _subs.delete(fn); };
    const getStore = () => _store;
    // One-line status (spec: oversized pastes fall back inline WITH a notice).
    let _noticeTimer = null;
    function showNotice(sid, text) {
      setStore({ notice: { sid: normSid(sid), text } });
      if (_noticeTimer) clearTimeout(_noticeTimer);
      _noticeTimer = setTimeout(() => { _noticeTimer = null; setStore({ notice: null }); }, 6000);
    }
    function noticeFor(sid) {
      const n = getStore().notice;
      return n && (!sid || n.sid === normSid(sid)) ? n.text : null;
    }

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

    // ---------------- rail-tile vocabulary (Task 1) ----------------
    const TILE_KINDS = { paste: 'paste', image: 'image', file: 'file' };
    // The DOM attribute data-conversation-session carries `session-<uuid>` while
    // the slot props carry the bare id (NOTES 1h); normalize so the owner can
    // match controllers, tiles and drafts across surfaces.
    const normSid = (s) => String(s || '').replace(/^session-/, '');
    function tileKindOf(rec) {
      if (rec && rec.kind && TILE_KINDS[rec.kind]) return rec.kind;
      return rec && String(rec.mime || '').indexOf('image/') === 0 ? TILE_KINDS.image : TILE_KINDS.paste;
    }
    const FILE_BADGES = {
      pdf: 'PDF', doc: 'DOC', docx: 'DOC', xls: 'XLS', xlsx: 'XLS', csv: 'CSV',
      ppt: 'PPT', pptx: 'PPT', json: 'JSON', md: 'MD', zip: 'ZIP', txt: 'TXT',
    };
    // Badge for a host draft-file tile: the extension via FILE_BADGES, else
    // the uppercased extension truncated, else FILE.
    function fileBadge(name) {
      const m = /\.([A-Za-z0-9]+)$/.exec(String(name || ''));
      const ext = m ? m[1].toLowerCase() : '';
      return FILE_BADGES[ext] || (ext ? ext.toUpperCase().slice(0, 4) : 'FILE');
    }
    // Type badge top-left of the tile: IMG/PDF/DOC/TXT style.
    function badgeText(rec) {
      const kind = tileKindOf(rec);
      if (kind === 'image') return 'IMG';
      if (kind === 'paste') return 'TXT';
      const m = /\.([A-Za-z0-9]+)$/.exec(String((rec && rec.name) || ''));
      const ext = m ? m[1].toLowerCase() : '';
      return FILE_BADGES[ext] || (ext ? ext.toUpperCase().slice(0, 4) : 'FILE');
    }
    // Meta line: `N lines · size` for text pastes, size only otherwise.
    function metaText(rec, linesWord) {
      const size = fmtBytes(rec && rec.bytes ? rec.bytes : 0);
      if (tileKindOf(rec) === 'paste') return ((rec && rec.lines) || 0) + ' ' + linesWord + ' · ' + size;
      return size;
    }
    // The composer element for a session: the slot props are not guaranteed on
    // every surface, so resolve by the region attribute and fall back to the
    // only composer on the page.
    function findComposerEl(sid) {
      try {
        const els = Array.prototype.slice.call(document.querySelectorAll('[data-composer-input], .QV5bUW_input'));
        if (!els.length) return null;
        if (sid) {
          const k = normSid(sid);
          const hit = els.find((el) => normSid(sessionIdOf(el)) === k);
          if (hit) return hit;
        }
        return els[0];
      } catch { return null; }
    }
    // Remove EVERY occurrence of a mention from draft text. The removal also
    // swallows one adjacent space/newline per occurrence so the draft does not
    // grow a double space where the mention stood. Returns {text, found, pos}
    // where `pos` is the index the FIRST occurrence started at — convert
    // re-inserts its text there. Every copy goes: a tile owns exactly one
    // mention, but the user may type a duplicate by hand, and dropping the
    // tile has to take all copies of its mention with it.
    function removeMentionFromText(text, mention) {
      const src = String(text || '');
      if (!mention) return { text: src, found: false, pos: -1 };
      let cur = src;
      let pos = -1;
      let idx = cur.indexOf(mention);
      let guard = 0;
      while (idx >= 0 && guard++ < 1000) {
        let start = idx;
        let end = idx + mention.length;
        const right = cur.charAt(end);
        const left = cur.charAt(idx - 1);
        if (right === ' ' || right === '\n') end += 1;
        else if (left === ' ' || left === '\n') start -= 1;
        if (pos < 0) pos = start;
        cur = cur.slice(0, start) + cur.slice(end);
        idx = cur.indexOf(mention);
      }
      return { text: cur, found: pos >= 0, pos };
    }

    // ---------------- HTTP to host ----------------
    // The workspace root the CLIENT knows about. The host resolves a session id to
    // its workspace, but the new-session composer has no session yet, so every
    // request also reports the client's active workspace — the `workspaces`
    // service store (ui-workspace): getSnapshot() -> { currentId, entries:
    // [{ workspace: { id, path, kind, label }, active }] }.
    let HOST_CTX = null;
    function currentWorkspaceRoot() {
      try {
        const svc = HOST_CTX && typeof HOST_CTX.get === 'function' ? HOST_CTX.get('workspaces') : null;
        const list = svc && svc.list;
        const snap = list && typeof list.getSnapshot === 'function' ? list.getSnapshot() : null;
        const entries = snap && Array.isArray(snap.entries) ? snap.entries : [];
        const hit = entries.find((e) => e && e.active) || entries[0];
        const p = hit && hit.workspace && typeof hit.workspace.path === 'string' ? hit.workspace.path : '';
        return String(p || '').replace(/[\\/]+$/, '');
      } catch {
        return '';
      }
    }

    async function api(method, path, body) {
      const workspace = currentWorkspaceRoot();
      let url = API + path;
      let payload = body;
      if (workspace) {
        if (method === 'GET') url += (url.indexOf('?') >= 0 ? '&' : '?') + 'workspace=' + encodeURIComponent(workspace);
        else payload = Object.assign({}, body || {}, { workspace });
      }
      const res = await fetch(url, {
        method, credentials: 'same-origin',
        headers: payload ? { 'Content-Type': 'application/json' } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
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
    // The viewer's autosave writes the file it already stages: `overwrite` keeps
    // the host from resolving a fresh collision name (-2, -3, …) on every edit.
    function saveText(sessionId, name, text) {
      return api('POST', '/save', { sessionId, text, name, overwrite: true }).then((r) => { if (!r.ok) throw new Error('save failed: ' + (r.error || '')); return r; });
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

    // ---------------- document file-drop (host seat behaviour) ----------
    // Re-implementation of the host attachment view's drop listeners
    // (dsh-client-ui-attachment client/drop-events.ts): the mounted view owns
    // document dragenter/dragover/dragleave/drop + window dragend while it is
    // mounted, keeps a nested-drag depth counter, and routes an accepted drop
    // through the seat's onAddFiles. FILE_DRAG_TOKEN_TYPE is the custom MIME
    // the app puts on its internal image drags (value verified in
    // @deepseek-ai/dsh-util-file-drag/src/index.ts); a token drag is only
    // accepted over the composer card.
    const FILE_DRAG_TOKEN_TYPE = 'application/x-dsh-file';
    // Members of a drop that are directories: the File a directory drop yields
    // is indistinguishable from an empty file, so the entry API is the only
    // source of that fact; browsers without it report no directories.
    function droppedDirectories(dataTransfer, files) {
      const directories = new Set();
      let fileIndex = 0;
      for (const item of dataTransfer.items) {
        if (item.kind !== 'file') continue;
        const file = files[fileIndex++];
        const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
        if (!entry || entry.isDirectory !== true) continue;
        if (file !== undefined) directories.add(file);
      }
      return directories;
    }
    function installDocumentDropEvents(canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag) {
      const fileTransfer = (event) => {
        const dataTransfer = event.dataTransfer;
        if (!dataTransfer || (!dataTransfer.types.includes('Files') && !dataTransfer.types.includes(FILE_DRAG_TOKEN_TYPE))) return null;
        if (dataTransfer.types.includes(FILE_DRAG_TOKEN_TYPE)
          && (!(event.target instanceof Element) || event.target.closest('[data-composer-card]') === null)) return null;
        return dataTransfer;
      };
      const reset = () => { dragDepth.current = 0; setDragActive(false); };
      const onDragEnter = (event) => {
        const dataTransfer = fileTransfer(event);
        if (!dataTransfer) return;
        event.preventDefault();
        dragDepth.current += 1;
        if (!dataTransfer.types.includes(FILE_DRAG_TOKEN_TYPE)) setDragActive(true);
      };
      const onDragOver = (event) => {
        const dataTransfer = fileTransfer(event);
        if (!dataTransfer) return;
        event.preventDefault();
        dataTransfer.dropEffect = canAcceptDrop ? 'copy' : 'none';
      };
      const onDragLeave = (event) => {
        if (!fileTransfer(event)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setDragActive(false);
        const leftViewport = event.clientX <= 0 || event.clientY <= 0
          || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight;
        if ((event.target === document.documentElement || event.target === document.body) && leftViewport) reset();
      };
      const onDrop = (event) => {
        const dataTransfer = fileTransfer(event);
        if (!dataTransfer) return;
        event.preventDefault();
        reset();
        if (!canAcceptDrop) return;
        const image = dataTransfer.types.includes(FILE_DRAG_TOKEN_TYPE) && typeof readFileDrag === 'function'
          ? readFileDrag(dataTransfer) : undefined;
        const files = image === undefined ? Array.prototype.slice.call(dataTransfer.files) : [image];
        if (files.length > 0) onAddFiles(files, droppedDirectories(dataTransfer, files));
      };
      document.addEventListener('dragenter', onDragEnter);
      document.addEventListener('dragover', onDragOver);
      document.addEventListener('dragleave', onDragLeave);
      document.addEventListener('drop', onDrop);
      window.addEventListener('dragend', reset);
      return () => {
        document.removeEventListener('dragenter', onDragEnter);
        document.removeEventListener('dragover', onDragOver);
        document.removeEventListener('dragleave', onDragLeave);
        document.removeEventListener('drop', onDrop);
        window.removeEventListener('dragend', reset);
      };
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


    // =================================================================
    // React components
    // =================================================================
    function themeStyle(t) {
      return {
        '--dcp-card': t.card, '--dcp-chip': t.chip, '--dcp-border': t.border,
        '--dcp-radius': t.radius, '--dcp-divider': t.divider, '--dcp-hover': t.hover,
        '--dcp-label': t.label, '--dcp-label2': t.label2, '--dcp-accent': t.accent,
        '--dcp-warnbg': t.warnbg || t.badgeBg, '--dcp-badgebg': t.badgeBg, '--dcp-fontcode': t.fontCode,
        '--dcp-run': t.run,
      };
    }

    // ---- Task 9: fused rail strip ----
    // The surface probe: nearest ancestor of [data-composer-input] whose
    // computed top border is wider than zero. Hosts that wrap the composer in
    // a bordered panel hand us its background, border colour and radius so
    // the dock can sit on that panel as its top strip. Base-skin composers
    // draw no top border at all (measured: borderTopWidth 0px across the whole
    // ancestor chain), the probe returns null and the dock keeps today's
    // unfused placement — the degradation the seat contract promises.
    function probeFuseSurface() {
      try {
        const input = document.querySelector('[data-composer-input]');
        if (!input) return null;
        let n = input.parentElement;
        while (n && n.nodeType === 1 && n !== document.body) {
          const cs = getComputedStyle(n);
          if (parseFloat(cs.borderTopWidth) > 0) {
            const r = parseFloat(cs.borderTopLeftRadius);
            return { bg: cs.backgroundColor, line: cs.borderTopColor, radius: (isNaN(r) ? 0 : r) + 'px' };
          }
          n = n.parentElement;
        }
        return null;
      } catch { return null; }
    }
    function fuseVars(fuse) {
      if (!fuse) return null;
      return { '--dcp-fuse-bg': fuse.bg, '--dcp-fuse-line': fuse.line, '--dcp-fuse-radius': fuse.radius };
    }
    // Fused placement lives in three pieces: the --dcp-fuse-* variables and
    // the data-dcp-fused attribute on our own dock (set only when the probe
    // found a surface), the dock's strip CSS below, and the pure-CSS seam
    // rules. Nothing here names a host class or touches host DOM.
    function useFuseSurface() {
      const [fuse, setFuse] = useState(() => probeFuseSurface());
      useEffect(() => {
        // The probe reads computed style, and a read performed synchronously
        // inside a MutationObserver callback can return the pre-recalc value
        // (measured on both profiles: borderTopWidth 0px inside the callback
        // vs 1px on the same node one tick later, same stylesheet). Defer every
        // recompute to the next animation frame, where style recalc has
        // settled, and collapse bursts of mutations into one probe.
        let pending = false;
        const recompute = () => {
          if (pending) return;
          pending = true;
          requestAnimationFrame(() => {
            pending = false;
            const f = probeFuseSurface();
            setFuse((p) => (p === null && f === null) ? p
              : (p && f && p.bg === f.bg && p.line === f.line && p.radius === f.radius ? p : f));
          });
        };
        recompute(); // settle once after mount, outside the mount dispatch
        let obs = null;
        try {
          obs = new MutationObserver(recompute);
          obs.observe(document.documentElement, { attributes: true });
          obs.observe(document.body, { attributes: true });
        } catch {}
        return () => { if (obs) { try { obs.disconnect(); } catch {} } };
      }, []);
      return fuse;
    }
    // One rail tile (Task 1 vocabulary): square tile, type badge top-left
    // (TXT/IMG/DOC/PDF style), name line, meta line (`N lines · size` for
    // text, size only otherwise), corner × on hover/focus, pencil only for
    // kind:'paste'. Every action goes through the owner — the tile never
    // touches the draft, the file list or the disk itself.
    function DcpTile({ tile, t, onOpen, onRemove, onConvert }) {
      const P = PRIMITIVES;
      const kind = tileKindOf(tile);
      const tl = (key) => (typeof t === 'function' ? t(key) : (TILE_COPY.en[key] || key));
      return h('div', {
        className: 'dcp-tile' + (kind === 'image' ? '' : ' dcp-tile-doc'), role: 'button', tabIndex: 0,
        'data-tile': tile.name, 'data-kind': kind,
        title: tile.name + ' — ' + mentionFor(tile.rel),
        'aria-label': tile.name,
        onClick: () => onOpen(tile),
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(tile); } },
      },
        h('span', {
          className: 'dcp-tile-badge' + (tile.secret ? ' secret' : ''),
          title: tile.secret ? 'May contain a key or token — warn only' : 'Staged paste',
        }, badgeText(tile)),
        h('span', { className: 'dcp-tile-tools', onClick: (e) => e.stopPropagation() },
          kind === 'paste'
            ? h('button', {
                type: 'button', className: 'dcp-tile-pencil',
                'aria-label': tl('convert'), title: tl('convert'),
                onClick: () => onConvert(tile),
              }, P && P.IconEditOutlineRegular ? h(P.IconEditOutlineRegular, { size: 12 }) : '✎')
            : null,
          h('button', {
            type: 'button', className: 'dcp-tile-x',
            'aria-label': tl('remove'), title: tl('remove'),
            onClick: () => onRemove(tile),
          }, '×'),
        ),
        h('span', { className: 'dcp-tile-name' }, tile.name),
        h('span', { className: 'dcp-tile-meta' }, metaText(tile, tl('lines'))),
      );
    }

    function DcpDock(props) {
      const nodeRef = useRef(null);
      const railRef = useRef(null);
      const [sessionId, setSessionId] = useState(props.sessionId || (props.session && props.session.id) || null);
      const [theme, setTheme] = useState(() => themeTokens());
      const fuse = useFuseSurface();
      const [scroll, setScroll] = useState({ left: false, right: false });
      const tl = (key) => (typeof props.t === 'function' ? props.t(key) : (TILE_COPY.en[key] || key));
      useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);
      useSyncExternalStore(subSeatLive, getSeatLiveVersion, getSeatLiveVersion);
      useSyncExternalStore(subscribeStore, getStore, getStore);

      useEffect(() => {
        const node = nodeRef.current;
        const s0 = sessionIdOf(node) || sessionId;
        if (s0 !== sessionId) setSessionId(s0);
        let obs = null;
        try {
          const region = (node && node.closest('[data-conversation], [data-composer-variant], [data-composer-card], [data-sidebar-right-session], [data-conversation-session]')) || null;
          if (region && region.nodeType === 1) {
            obs = new MutationObserver(() => {
              const s = sessionIdOf(region);
              if (s && s !== sessionId) setSessionId(s);
            });
            obs.observe(region, { attributes: true, subtree: true });
          }
        } catch {}
        let tObs = null;
        try { tObs = watchTheme(() => setTheme(themeTokens())); } catch {}
        return () => { if (obs) { try { obs.disconnect(); } catch {} } if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);

      // The owner acts on the session this dock shows.
      useEffect(() => { ownerAttach(sessionId || ''); }, [sessionId]);

      const tiles = ownerTiles(sessionId || '');
      const depth = undoDepth(sessionId || '');
      const notice = noticeFor(sessionId || '');

      const onOpen = useCallback((tile) => {
        ownerAttach(sessionId);
        // Document tiles open in the right panel on the active face; image
        // tiles keep the slide-over preview (openPanel decides).
        openPanel(tile, sessionId);
      }, [sessionId]);
      const onRemove = useCallback((tile) => {
        ownerAttach(sessionId);
        ownerRemove(tile, { sid: sessionId, deleteFile: true });
      }, [sessionId]);
      const onConvert = useCallback((tile) => {
        ownerAttach(sessionId);
        ownerConvert(tile);
      }, [sessionId]);
      const onUndo = useCallback(() => {
        ownerAttach(sessionId);
        ownerUndo();
      }, [sessionId]);

      // Edge arrows: visible only while the row actually overflows or is
      // scrolled away from either end.
      const updateScroll = useCallback(() => {
        const el = railRef.current;
        if (!el) { setScroll((s) => (s.left || s.right ? { left: false, right: false } : s)); return; }
        const max = el.scrollWidth - el.clientWidth;
        const left = el.scrollLeft > 2;
        const right = el.scrollLeft < max - 2;
        setScroll((s) => (s.left === left && s.right === right ? s : { left, right }));
      }, []);
      useEffect(() => {
        updateScroll();
        let ro = null;
        try {
          if (typeof ResizeObserver === 'function' && railRef.current) {
            ro = new ResizeObserver(updateScroll);
            ro.observe(railRef.current);
          }
        } catch {}
        window.addEventListener('resize', updateScroll);
        return () => {
          if (ro) { try { ro.disconnect(); } catch {} }
          window.removeEventListener('resize', updateScroll);
        };
      }, [tiles.length, updateScroll]);
      const scrollByDir = (dir) => {
        const el = railRef.current;
        if (el) el.scrollBy({ left: dir * Math.max(120, Math.round(el.clientWidth * 0.8)), behavior: 'smooth' });
      };

      // FALLBACK seat: while the attachments seat is live with owner props the
      // rail renders inside the composer card instead (DcpAttachmentsRail);
      // this dock row stays only for the day that seat's shape changes.
      // The row mounts only when non-empty (an undo opportunity keeps the dock
      // alive even after clear emptied the row).
      if (seatLive) return null;
      if (!tiles.length && !depth && !notice) return null;
      return h('div', {
        ref: nodeRef, className: 'dcp-dock',
        style: fuse ? Object.assign(themeStyle(theme), fuseVars(fuse)) : themeStyle(theme),
        'data-dcp-fused': fuse ? '1' : undefined,
      },
        tiles.length ? h('div', { className: 'dcp-rail-wrap' },
          scroll.left ? h('button', { type: 'button', className: 'dcp-rail-arrow', 'aria-label': tl('scrollLeft'), title: tl('scrollLeft'), onClick: () => scrollByDir(-1) }, '‹') : null,
          h('div', { className: 'dcp-rail', ref: railRef, onScroll: updateScroll, 'aria-label': tl('rail'), 'data-dcp-compact': tiles.some((c) => tileKindOf(c) === 'image') ? undefined : '1' },
            tiles.map((c) => h(DcpTile, { key: c.name, tile: c, t: props.t, onOpen: onOpen, onRemove: onRemove, onConvert: onConvert }))),
          scroll.right ? h('button', { type: 'button', className: 'dcp-rail-arrow', 'aria-label': tl('scrollRight'), title: tl('scrollRight'), onClick: () => scrollByDir(1) }, '›') : null,
        ) : null,
        depth ? h('button', {
          type: 'button', className: 'dcp-undo',
          'aria-label': tl('undo'), title: tl('undo'), onClick: onUndo,
        }, '↺') : null,
        notice ? h('span', { className: 'dcp-notice', role: 'status' }, notice) : null,
      );
    }

    // One host draft attachment in tile vocabulary (the seat's owner props are
    // the only source of truth): image thumbnails fill the square tile (host
    // ComposerAttachments behaviour — refusal tooltip, retry on upload error,
    // progress while uploading); file tiles carry the paste tile's
    // badge/name/meta lines with the host's upload states (uploading /
    // failed + retry). Every control routes through the seat's owner props;
    // the tile never touches the host draft or the attachment service itself.
    function DcpHostAttachmentTile({ attachment, uploads, onRemoveAttachment, onRetryFile, uploadFailureText, onOpenHostFile, t }) {
      const tl = (key) => (typeof t === 'function' ? t(key) : (TILE_COPY.en[key] || key));
      const upload = uploads ? uploads[attachment.id] : undefined;
      const status = upload ? upload.status : 'ready';
      const uploading = status === 'uploading';
      const failed = status === 'error';
      const isFile = attachment.kind === 'file';
      const name = isFile ? String((attachment.file && attachment.file.name) || '') : '';
      const bytes = isFile && attachment.file ? attachment.file.size : 0;
      const progress = (uploading && upload && typeof upload.total === 'number' && upload.total > 0)
        ? Math.min(1, Math.max(0, (upload.loaded || 0) / upload.total))
        : undefined;
      const track = h('span', { className: 'dcp-tile-progress', 'aria-hidden': true },
        h('span', {
          className: 'dcp-tile-progress-bar',
          style: progress === undefined ? undefined : { width: (progress * 100) + '%' },
        }));
      const xBtn = h('span', { className: 'dcp-tile-tools', onClick: (e) => e.stopPropagation() },
        h('button', {
          type: 'button', className: 'dcp-tile-x',
          'aria-label': tl('remove') + (name ? ' ' + name : ''), title: tl('remove'),
          onClick: () => onRemoveAttachment(attachment.id),
        }, '×'));
      if (!isFile) {
        // image kind: refusal (a reason the Host named) disables the thumb and
        // carries the explanation as its label; a plain failure retries.
        const refused = failed && upload && upload.reason !== undefined && typeof uploadFailureText === 'function'
          ? uploadFailureText(upload.reason) : undefined;
        const retryable = failed && refused === undefined;
        return h('div', {
          className: 'dcp-tile dcp-tile-imgwrap' + (failed ? ' dcp-tile-fail' : ''),
          'data-kind': 'image',
          title: refused || name || undefined,
        },
          h('button', {
            type: 'button',
            className: 'dcp-tile-imgbtn' + (failed ? ' dcp-tile-imgbtn-fail' : '') + (refused ? ' dcp-tile-imgbtn-refused' : ''),
            'aria-label': refused || (retryable ? tl('retryUpload') : undefined),
            onClick: retryable ? () => onRetryFile(attachment.id) : (typeof onOpenHostFile === 'function' ? () => onOpenHostFile(attachment) : undefined),
          },
            attachment.previewUrl ? h('img', { src: attachment.previewUrl, alt: name || 'image', draggable: false }) : null,
            failed && refused === undefined ? h('span', { className: 'dcp-tile-failglyph', 'aria-hidden': true }, '!') : null,
          ),
          uploading ? track : null,
          xBtn,
        );
      }
      // file kind: the host's upload states replace the meta line while the
      // upload is in flight or refused; a refused file tile retries as a whole.
      const meta = uploading ? tl('uploading') : failed ? tl('uploadFailed') : fmtBytes(bytes);
      return h('div', {
        className: 'dcp-tile dcp-tile-doc' + (failed ? ' dcp-tile-fail' : ''),
        role: failed ? 'button' : undefined,
        tabIndex: failed ? 0 : undefined,
        'data-kind': 'file',
        title: name || undefined,
        'aria-label': name || undefined,
        onClick: failed ? () => onRetryFile(attachment.id) : (typeof onOpenHostFile === 'function' ? () => onOpenHostFile(attachment) : undefined),
        onKeyDown: failed ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onRetryFile(attachment.id); } } : undefined,
      },
        h('span', { className: 'dcp-tile-badge' }, fileBadge(name)),
        xBtn,
        h('span', { className: 'dcp-tile-name' }, name),
        h('span', { className: 'dcp-tile-meta' }, meta),
        uploading ? track : null,
      );
    }

    // The composer's own attachment rail (Task 1 seat change): the host renders
    // conversation.input.attachments INSIDE [data-composer-card], above the
    // draft editor. This component takes that seat at priority -1 (the host's
    // own ComposerAttachments row renders at the default priority; the slot
    // registry renders the lowest-priority live entry and throws on a second
    // registration at an occupied priority) and renders the host's draft
    // attachments and the paste tiles in ONE .dcp-rail row. FEATURE-DETECTED at
    // render: when the seat's owner props are absent (attachments array +
    // onRemoveAttachment function) the component renders nothing and publishes
    // seatLive=false so the conversation.input.dock fallback row takes over —
    // the feature never dies on a host shape change. Rail behaviour mirrors
    // the host AttachmentRail: edge arrows only at the ends, wheel translated
    // to horizontal scroll, newest tile revealed when the row grows.
    function DcpAttachmentsRail(props) {
      const ownerProps = !!(props && Array.isArray(props.attachments) && typeof props.onRemoveAttachment === 'function');
      const nodeRef = useRef(null);
      const railRef = useRef(null);
      const dragDepth = useRef(0);
      const prevCount = useRef(-1);
      const [sessionId, setSessionId] = useState(props.sessionId || null);
      const [theme, setTheme] = useState(() => themeTokens());
      const fuse = useFuseSurface();
      const [scroll, setScroll] = useState({ left: false, right: false });
      const [dragActive, setDragActive] = useState(false);
      const tl = (key) => (typeof props.t === 'function' ? props.t(key) : (TILE_COPY.en[key] || key));
      useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);
      useSyncExternalStore(subscribeStore, getStore, getStore);

      // Seat liveness for the dock fallback, published before paint so the
      // dock never double-renders the row in the same commit.
      useLayoutEffect(() => { setSeatLive(ownerProps); }, [ownerProps]);
      useEffect(() => () => setSeatLive(false), []);

      // Session id: the seat runtime hands `sessionId` in the entry props (the
      // dock does the same); the DOM scan is only a fallback for hosts that
      // stop passing it. The scan anchors at the composer card because this
      // component's own node only exists once a non-empty row has rendered —
      // anchoring at it alone deadlocks (no tiles → no node → no session).
      useEffect(() => {
        const s = props.sessionId;
        if (typeof s === 'string' && s && s !== sessionId) setSessionId(s);
      }, [props.sessionId]);
      useEffect(() => {
        const node = nodeRef.current || document.querySelector('[data-composer-card]');
        let obs = null;
        try {
          const region = (node && node.closest('[data-conversation], [data-composer-variant], [data-composer-card], [data-sidebar-right-session], [data-conversation-session]')) || null;
          if (region && region.nodeType === 1) {
            const s0 = sessionIdOf(region);
            if (s0 && s0 !== sessionId) setSessionId(s0);
            obs = new MutationObserver(() => {
              const s = sessionIdOf(region);
              if (s && s !== sessionId) setSessionId(s);
            });
            obs.observe(region, { attributes: true, subtree: true });
          }
        } catch {}
        let tObs = null;
        try { tObs = watchTheme(() => setTheme(themeTokens())); } catch {}
        return () => { if (obs) { try { obs.disconnect(); } catch {} } if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);

      // The owner acts on the session this rail shows.
      useEffect(() => { ownerAttach(sessionId || ''); }, [sessionId]);

      const attachments = ownerProps && Array.isArray(props.attachments) ? props.attachments : [];
      const tiles = ownerProps ? ownerTiles(sessionId || '') : [];
      const depth = ownerProps ? undoDepth(sessionId || '') : 0;
      const itemCount = attachments.length + tiles.length;
      const notice = noticeFor(sessionId || '');

      const onOpen = useCallback((tile) => {
        ownerAttach(sessionId);
        // Document tiles open in the right panel on the active face; image
        // tiles keep the slide-over preview (openPanel decides).
        openPanel(tile, sessionId);
      }, [sessionId]);
      const onRemove = useCallback((tile) => {
        ownerAttach(sessionId);
        ownerRemove(tile, { sid: sessionId, deleteFile: true });
      }, [sessionId]);
      const onConvert = useCallback((tile) => {
        ownerAttach(sessionId);
        ownerConvert(tile);
      }, [sessionId]);
      const onUndo = useCallback(() => {
        ownerAttach(sessionId);
        ownerUndo();
      }, [sessionId]);

      // Edge arrows: visible only while the row actually overflows or is
      // scrolled away from either end.
      const updateScroll = useCallback(() => {
        const el = railRef.current;
        if (!el) { setScroll((s) => (s.left || s.right ? { left: false, right: false } : s)); return; }
        const max = el.scrollWidth - el.clientWidth;
        const left = el.scrollLeft > 2;
        const right = el.scrollLeft < max - 2;
        setScroll((s) => (s.left === left && s.right === right ? s : { left, right }));
      }, []);
      // Host AttachmentRail behaviour: reveal the newest tile when the row
      // grows (mount over an existing draft keeps the start), arrows and
      // scroll state follow the element through resizes.
      useLayoutEffect(() => {
        const el = railRef.current;
        if (!el) { prevCount.current = -1; return; }
        if (prevCount.current !== -1 && itemCount > prevCount.current) {
          el.scrollLeft = el.scrollWidth - el.clientWidth;
        }
        prevCount.current = itemCount;
        updateScroll();
      }, [itemCount, updateScroll]);
      useEffect(() => {
        updateScroll();
        const el = railRef.current;
        let ro = null;
        try {
          if (typeof ResizeObserver === 'function' && el) {
            ro = new ResizeObserver(updateScroll);
            ro.observe(el);
          }
        } catch {}
        window.addEventListener('resize', updateScroll);
        // Host AttachmentRail behaviour: vertical wheel pages the overflow
        // sideways (non-passive so preventDefault holds); line/page modes
        // scale like the host's own listener.
        let wheel = null;
        try {
          if (el) {
            wheel = (event) => {
              if (event.deltaY === 0) return;
              event.preventDefault();
              const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.clientWidth : 1;
              const delta = event.deltaX !== 0
                ? event.deltaX * scale
                : Math.sign(event.deltaY) * Math.min(Math.abs(event.deltaY) * scale, 60);
              el.scrollBy({ left: delta, behavior: 'auto' });
            };
            el.addEventListener('wheel', wheel, { passive: false });
          }
        } catch {}
        return () => {
          if (ro) { try { ro.disconnect(); } catch {} }
          window.removeEventListener('resize', updateScroll);
          try { if (wheel && el) el.removeEventListener('wheel', wheel); } catch {}
        };
      }, [itemCount, updateScroll]);
      // Publish the seat owner's onAddFiles for the other surfaces: the paste
      // guard registers into conversation.input.left instead of the seat, so
      // it reaches the host pipeline through this publication (Task 3 image
      // handoff). Unpublished on unmount / prop loss so a stale seat can never
      // swallow a paste.
      useEffect(() => {
        if (!ownerProps) return undefined;
        ownerPublishAddFiles(sessionId, props.onAddFiles, props.readFileDrag);
        return () => ownerPublishAddFiles(sessionId, null);
      }, [ownerProps, props.onAddFiles, props.readFileDrag, sessionId]);

      // Host ComposerAttachments behaviour: the mounted view owns the
      // document-level file-drop listeners and the drop invitation while a
      // drag is over the page.
      useEffect(() => {
        if (!ownerProps) return undefined;
        const onAddFiles = typeof props.onAddFiles === 'function' ? props.onAddFiles : null;
        if (!onAddFiles) return undefined;
        const readFileDrag = typeof props.readFileDrag === 'function' ? props.readFileDrag : undefined;
        return installDocumentDropEvents(!!props.canAcceptDrop, onAddFiles, dragDepth, setDragActive, readFileDrag);
      }, [ownerProps, props.canAcceptDrop, props.onAddFiles, props.readFileDrag]);

      if (!ownerProps) return null;
      // The row mounts only when the rail would have content (an undo
      // opportunity keeps the seat alive after clear emptied the row).
      if (!itemCount && !depth && !notice) return null;
      const scrollByDir = (dir) => {
        const el = railRef.current;
        if (el) el.scrollBy({ left: dir * Math.max(120, Math.round(el.clientWidth * 0.8)), behavior: 'smooth' });
      };
      // Host-uploaded attachments: files open read-only in the panel (their
      // bytes live in DSH's attachment store, so no editor), images open the
      // in-place preview from the host's own thumbnail URL. Plain function,
      // not useCallback: it is declared after the early returns above, so a
      // hook here would violate the rules of hooks.
      const onOpenHostFile = (a) => {
        const isImg = !!(a && a.kind !== 'file');
        openPanel({
          name: (a && a.file && a.file.name) || 'attachment',
          rel: '', bytes: (a && a.file && a.file.size) || 0,
          mime: isImg ? ((a.file && a.file.type) || 'image/png') : 'application/octet-stream',
          kind: isImg ? TILE_KINDS.image : TILE_KINDS.file,
          previewUrl: a && a.previewUrl,
        }, sessionId);
      };
      return h('div', {
        ref: nodeRef, className: 'dcp-dock dcp-dock-attachments',
        style: fuse ? Object.assign(themeStyle(theme), fuseVars(fuse)) : themeStyle(theme),
        'data-dcp-fused': fuse ? '1' : undefined,
      },
        itemCount ? h('div', { className: 'dcp-rail-wrap' },
          scroll.left ? h('button', { type: 'button', className: 'dcp-rail-arrow', 'aria-label': tl('scrollLeft'), title: tl('scrollLeft'), onClick: () => scrollByDir(-1) }, '‹') : null,
          h('div', { className: 'dcp-rail', ref: railRef, onScroll: updateScroll, 'aria-label': tl('rail'), 'data-dcp-compact': (attachments.some((a) => a.kind !== 'file') || tiles.some((c) => tileKindOf(c) === 'image')) ? undefined : '1' },
            attachments.map((a) => h(DcpHostAttachmentTile, {
              key: String(a.id), attachment: a, uploads: props.uploads,
              onRemoveAttachment: props.onRemoveAttachment,
              onRetryFile: typeof props.onRetryFile === 'function' ? props.onRetryFile : () => {},
              uploadFailureText: typeof props.uploadFailureText === 'function' ? props.uploadFailureText : () => '',
              onOpenHostFile,
              t: props.t,
            })),
            tiles.map((c) => h(DcpTile, { key: c.name, tile: c, t: props.t, onOpen: onOpen, onRemove: onRemove, onConvert: onConvert }))),
          scroll.right ? h('button', { type: 'button', className: 'dcp-rail-arrow', 'aria-label': tl('scrollRight'), title: tl('scrollRight'), onClick: () => scrollByDir(1) }, '›') : null,
        ) : null,
        depth ? h('button', {
          type: 'button', className: 'dcp-undo',
          'aria-label': tl('undo'), title: tl('undo'), onClick: onUndo,
        }, '↺') : null,
        notice ? h('span', { className: 'dcp-notice', role: 'status' }, notice) : null,
        dragActive ? h('div', { className: 'dcp-drop-mask', role: 'status' },
          h('div', { className: 'dcp-drop-card' },
            h('div', { className: 'dcp-drop-title' }, props.canAcceptDrop ? tl('dropTitle') : tl('dropBlocked')),
            props.canAcceptDrop && props.dropLimits
              ? h('div', { className: 'dcp-drop-desc' }, props.dropLimits.count + ' · ' + props.dropLimits.size)
              : null,
          )) : null,
      );
    }

    // The chain seat only hands over `UserBeforeOwnerProps` — `{ source, kind }`,
    // with `source` an opaque durable-message source (verified in app.asar:
    // `readonly source: unknown`, `readonly kind: 'user' | 'steering'`, and
    // dsh-liveshare's `shareViewerAuthor(source)` reads only `source.kind` /
    // `source.principal`). Neither the message text nor a session id is part of
    // the owner props, so the card is elected for every `user` row and finds its
    // marker in the rendered row: the seat is a sibling of the bubble content, so
    // the parent element carries the sent text. Documented fallback in NOTES.md.
    function DcpUserBeforeCard(props) {
      const matched = props && props.matched;
      const nodeRef = useRef(null);
      const [info, setInfo] = useState(null);
      // The card lands inside the host's message list, outside every seat root
      // that carries the --dcp-* variables inline; without its own themeStyle
      // it would keep the light fallbacks in dark appearance.
      const [theme, setTheme] = useState(() => themeTokens());
      useEffect(() => {
        let tObs = null;
        try { tObs = watchTheme(() => setTheme(themeTokens())); } catch {}
        return () => { if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);
      useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);
      const version = getCardsVersion();

      useEffect(() => {
        if (!matched) { setInfo(null); return undefined; }
        const timers = [];
        const scan = () => {
          const node = nodeRef.current;
          if (!node || !node.parentElement) return;
          let text = '';
          try { text = node.parentElement.innerText || ''; } catch { text = ''; }
          const m = text.match(/\[dsh-clean-paste:([^\]]+)\]/);
          setInfo(m ? m[1] : null);
        };
        scan();
        timers.push(setTimeout(scan, 0), setTimeout(scan, 250));
        return () => { timers.forEach((t) => clearTimeout(t)); };
      }, [matched, version]);

      if (!info) return null;
      const sep = info.indexOf(' · ');
      const fname = (sep > 0 ? info.slice(0, sep) : info).trim();
      const rest = sep > 0 ? info.slice(sep + 3) : '';
      const s = sessionIdOf(nodeRef.current) || '';
      return h('div', {
        ref: nodeRef,
        className: 'dcp-card-collapsed', role: 'button', tabIndex: 0, title: 'Open staged file',
        style: themeStyle(theme),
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
      // Latest text for the debounced save: the timeout callback closes over
      // the render that SCHEDULED it, so reading `text` there saves one edit
      // late; the ref is updated synchronously on every keystroke and load.
      const textRef = useRef('');
      const [imgUrl, setImgUrl] = useState(null);
      const [loading, setLoading] = useState(false);
      const [err, setErr] = useState(null);
      const [saved, setSaved] = useState(false);
      const saveTimer = useRef(null);
      const editorRef = useRef(null);
      const gutterRef = useRef(null);
      // Review focus 5: removing a tile while its viewer is open closes the
      // panel. Read-only viewers (opened from a SENT message's collapsed card)
      // are not tile-backed and stay open.
      const cardsVersion = useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);
      useEffect(() => {
        const v = _store.viewer;
        if (!v || v.readOnly || !v.file || !v.sessionId) return;
        const alive = loadCards(v.sessionId).some((c) => c.name === v.file.name);
        if (!alive) setStore({ viewer: null });
      }, [cardsVersion]);

      useEffect(() => {
        let tObs = null;
        try { tObs = watchTheme(() => setTheme(themeTokens())); } catch {}
        return () => { if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);

      const file = viewer && viewer.file;
      const sessionId = viewer && viewer.sessionId;
      const readOnly = viewer && viewer.readOnly;
      const isImage = file && (file.mime || '').indexOf('image/') === 0;

      useEffect(() => {
        if (!file || readOnly) return;
        // Host attachments carry their own preview URL; there is no staged
        // file to read back for them.
        if (file.previewUrl) { setImgUrl(file.previewUrl); setLoading(false); return; }
        let alive = true;
        setLoading(true); setErr(null);
        (async () => {
          try {
            const r = await readBack(sessionId, file.name);
            if (!alive) return;
            if (isImage) { if (r.imageBase64) setImgUrl('data:' + (r.mime || file.mime) + ';base64,' + r.imageBase64); }
            else { textRef.current = r.text || ''; setText(r.text || ''); }
          } catch (e) { if (alive) setErr(e.message); }
          finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
      }, [file && file.name, sessionId, readOnly]);

      const doSave = useCallback(async () => {
        if (readOnly) return;
        // Review focus 5: a debounced save must never write back to a file
        // whose tile is gone (removed while the panel was open).
        if (!loadCards(sessionId).some((c) => c.name === file.name)) return;
        try {
          const r = await saveText(sessionId, file.name, textRef.current);
          file.bytes = r.bytes; file.lines = r.lines;
          setSaved(true); setTimeout(() => setSaved(false), 1500);
        } catch (e) { setErr(e.message); }
      }, [sessionId, file, readOnly]);

      const onEditorChange = useCallback((e) => {
        textRef.current = e.target.value;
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
          // Owner operation: the tile, its file AND its mention move together.
          ownerAttach(sessionId);
          await ownerRenameTile(file, newName);
        } catch (e) { setErr(e.message); }
      }, [sessionId, file, readOnly]);

      const doConvert = useCallback(async () => {
        // Owner operation: atomic convert — tile + mention + file gone, the
        // text placed where the mention was. The edited panel text rides along
        // so convert needs no read-back.
        const tile = text ? Object.assign({}, file, { text }) : file;
        ownerAttach(sessionId);
        await ownerConvert(tile);
      }, [sessionId, file, text]);

      const doCopyMention = useCallback(async () => {
        try { await navigator.clipboard.writeText(mentionFor(file.rel)); } catch {}
      }, [file]);

      const close = useCallback(() => setStore({ viewer: null }), []);
      // Escape must close the viewer even when focus sits outside the overlay
      // (e.g. still on the tile that opened it): the overlay's own onKeyDown
      // never fires in that case, so listen on the document while open.
      useEffect(() => {
        if (!viewer) return undefined;
        const onKey = (e) => {
          if (e.key !== 'Escape') return;
          e.stopPropagation(); e.preventDefault();
          setStore({ viewer: null });
        };
        document.addEventListener('keydown', onKey, true);
        return () => document.removeEventListener('keydown', onKey, true);
      }, [viewer]);
      const remove = useCallback(async () => {
        // Owner operation: tile + mention + file together; the owner closes
        // this viewer through closeViewerFor.
        ownerAttach(sessionId);
        await ownerRemove(file, { sid: sessionId, deleteFile: true });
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
            readOnly ? h('span', { className: 'dcp-v-readonly' }, (file && file.rel) ? 'read-only (file edited or removed since send)' : 'read-only preview — host attachment')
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
    // Right-panel document body (native / better-sidebar faces)
    // =================================================================
    // Navigation params arrive through the seat's useTabInfo prop. Paste
    // tiles get an editable editor with a line-number gutter; file tiles get
    // a read-only preview. The debounced save writes only while the tile
    // still exists; removal while open cancels pending saves and closes the
    // tab (no save fires after the tile is gone).
    function DcpPanelBody(props) {
      const info = (typeof props.useTabInfo === 'function' ? props.useTabInfo() : null) || {};
      const tab = info.tab || info;
      const nav = tab.navigation || {};
      panelBodyRenderedAt = Date.now();
      // The seat hands back only what it stored; fill the gaps from the cache
      // openPanel wrote (nav.params may carry a partial object).
      const params = Object.assign({}, panelParamsCache.get(panelOpenName) || {}, nav.params || {});
      try { window.__dcpLastParams = { openName: panelOpenName, cache: panelParamsCache.get(panelOpenName) || null, nav: nav.params || null, merged: params, inst: INST, hasUseTabInfo: typeof props.useTabInfo, tabKeys: info.tab ? Object.keys(info.tab) : null, propKeys: Object.keys(props) }; } catch {}
      const actions = tab.actions || {};
      const name = params.name || '';
      const sid = params.sessionId || '';
      const tileKind = params.tileKind || tileKindOf(params);
      const readOnly = tileKind !== TILE_KINDS.paste;
      // Host-uploaded attachments live in DSH's attachment store, not in our
      // saveDir: there is nothing to read back or save, so the panel shows a
      // static notice instead of an editor.
      const hostManaged = !params.path && tileKind !== TILE_KINDS.paste;
      const t = props.t || ((k) => k);
      // Live theme: the panel body inlines tokens like every other surface, so
      // an appearance flip while the tab is open must re-render it (watchTheme),
      // otherwise it keeps the stale appearance's ink until remount.
      const [theme, setTheme] = useState(() => themeTokens());
      useEffect(() => {
        let tObs = null;
        try { tObs = watchTheme(() => setTheme(themeTokens())); } catch {}
        return () => { if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);
      const [text, setText] = useState('');
      // See DcpViewer: the debounced save must read the LATEST text, not the
      // one captured by the render that scheduled the timeout.
      const textRef = useRef('');
      const [loading, setLoading] = useState(false);
      const [err, setErr] = useState(null);
      const [saved, setSaved] = useState(false);
      const gutterRef = useRef(null);
      const saveTimer = useRef(null);
      useEffect(() => {
        if (!name) return undefined;
        let alive = true;
        setLoading(true); setErr(null);
        // Params carry the in-memory paste text when the tile has it; only a
        // missing seed falls back to the staged file via the host /read route.
        // Read-only file previews load through the same path.
        const seeded = typeof params.text === 'string' ? params.text : '';
        if (hostManaged) { setLoading(false); setText(''); return undefined; }
        if (seeded) {
          textRef.current = seeded; setText(seeded); setLoading(false);
          return undefined;
        }
        (async () => {
          try {
            const r = await readBack(sid, name);
            if (alive) { textRef.current = r.text || ''; setText(r.text || ''); }
          } catch (e) { if (alive) setErr(e.message); }
          finally { if (alive) setLoading(false); }
        })();
        return () => { alive = false; };
      }, [name, sid, readOnly]);
      // Removal while open: cancel the pending debounce, then close the tab.
      useEffect(() => {
        if (!name) return undefined;
        const id = setInterval(() => {
          if (loadCards(sid).some((c) => c.name === name)) return;
          if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
          if (panelOpenName === name) panelOpenName = null;
          if (typeof actions.close === 'function') { try { actions.close(); } catch {} }
        }, 400);
        return () => {
          clearInterval(id);
          if (saveTimer.current) { clearTimeout(saveTimer.current); saveTimer.current = null; }
        };
      }, [name, sid, actions]);
      const doSave = useCallback(async () => {
        if (readOnly) return;
        // A debounced save must never write back to a file whose tile is gone.
        if (!loadCards(sid).some((c) => c.name === name)) return;
        try {
          await saveText(sid, name, textRef.current);
          setSaved(true); setTimeout(() => setSaved(false), 1500);
        } catch (e) { setErr(e.message); }
      }, [sid, name, readOnly]);
      const onChange = useCallback((e) => {
        textRef.current = e.target.value;
        setText(e.target.value); setSaved(false);
        if (saveTimer.current) clearTimeout(saveTimer.current);
        saveTimer.current = setTimeout(doSave, 600);
      }, [doSave]);
      const onGutterScroll = useCallback((e) => {
        if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop;
      }, []);
      const lines = text ? lineCount(text) : 0;
      const gutter = [];
      for (let i = 1; i <= Math.min(lines, 5000); i++) gutter.push(i);
      return h('div', { className: 'dcp-panel-root dcp-cos', style: themeStyle(theme) },
        h('div', { className: 'dcp-v-head' },
          h('span', { className: 'dcp-fname' }, name),
          h('span', { className: 'dcp-v-stats' }, hostManaged ? fmtBytes(params.bytes || 0) : lines + ' ' + t('lines')),
        ),
        h('div', { className: 'dcp-v-body' },
          hostManaged
            ? h('div', { className: 'dcp-v-notice', style: { padding: '12px', whiteSpace: 'normal' } }, t('panelHostManaged'))
            : h('div', { className: 'dcp-v-editor-wrap' },
                h('div', { ref: gutterRef, className: 'dcp-v-linenums', 'aria-hidden': 'true' }, gutter.map((n) => h('div', { key: n }, String(n)))),
                h('textarea', {
                  className: 'dcp-v-editor', value: text, readOnly: readOnly,
                  'aria-label': readOnly ? t('panelReadonly') : name,
                  onChange: onChange, onScroll: onGutterScroll, spellCheck: false, wrap: 'off',
                }),
              ),
        ),
        h('div', { className: 'dcp-v-foot' },
          readOnly
            ? h('span', { className: 'dcp-v-notice' }, t('panelReadonly'))
            : h('span', { className: 'dcp-v-notice' },
                saved ? t('panelSaved') : (err ? (t('panelError') + err) : (loading ? t('panelLoading') : t('panelAutosave')))),
        ),
      );
    }

    // Chip title for the panel tab: the staged file's name.
    function DcpPanelTitle(props) {
      const info = (typeof props.useTabInfo === 'function' ? props.useTabInfo() : null) || {};
      const tab = info.tab || info;
      const params = (tab.navigation || {}).params || {};
      const t = props.t || ((k) => k);
      return h('span', { className: 'dcp-panel-chip' }, params.name || t('panelTitle'));
    }

    // =================================================================
    // Paste interception
    // =================================================================
    async function handleImagePaste(ev, cd, item, sid) {
      // Returns a staged record, or null when the clipboard item carries no
      // File. Both file modes stage: DSH does not document a way to detect the
      // session model's vision capability, so 'file-for-non-vision' falls back
      // to the same staging as 'file-always' (recorded in NOTES.md).
      const blob = item && typeof item.getAsFile === 'function' ? item.getAsFile() : null;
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
      // The host re-renders the draft asynchronously, so a single rAF can walk a
      // stale DOM: the inserted text is not there yet, the walk finds no target
      // and the caret is left wherever the last click left it (measured: a
      // convert on the last tile ended unfocused with the caret at composer
      // start). Walk again on following frames until the target exists.
      let tries = 0;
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
          if (!target) {
            if (++tries < 30 && typeof window.requestAnimationFrame === 'function') { window.requestAnimationFrame(place); }
            return;
          }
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

    // Range.toString() measures the DOM's textContent, which misses the newline
    // characters a contenteditable renders as block boundaries — so caret offsets
    // only line up with the draft string when the two lengths match. When they do
    // not, slicing at the DOM offset cuts mid-token (observed: a mention split at
    // its last two characters, line fragments displaced), so fall back to the
    // lossless append instead of guessing.
    function caretOffsetsAlign(composerEl, base) {
      if (!composerEl) return false;
      try {
        const probe = document.createRange();
        probe.selectNodeContents(composerEl);
        return probe.toString().length === String(base == null ? '' : base).length;
      } catch { return false; }
    }

    function insertDraftText(text, draft, setDraft, composerEl) {
      if (typeof setDraft !== 'function' || text === '') return false;
      const base = typeof draft === 'string' ? draft : '';
      const caretRaw = readComposerSelection(composerEl);
      const caret = caretRaw !== null && caretOffsetsAlign(composerEl, base) ? caretRaw : null;
      // Append through the official setDraft API and report success: callers
      // treat `false` as "insertion failed" and fall back to execCommand, which
      // would insert the text a SECOND time at the live selection (observed:
      // duplicated / concatenated mentions after rapid pastes). setDraft is the
      // documented official path and reliably re-renders the composer.
      if (caret === null) { setDraft(base === '' ? text : base + '\n' + text); return true; }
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
      // Chrome reports file-only clipboard content with types ["Files"]: the MIME
      // type lives on the dataTransfer items alone, so image files must be
      // detected through both channels. Measured 2026-12-09 on a real Ctrl+V
      // paste of a png: types ["Files"], items[0] { kind: "file", type:
      // "image/png" }; a types-only check silently skipped every image paste.
      const imgItem = cd.items
        ? Array.prototype.find.call(cd.items, (it) => (it.type || '').indexOf('image/') === 0)
        : null;
      const hasImage = !!imgItem || !!(cd.types && Array.prototype.some.call(cd.types, (t) => /image\//i.test(t)));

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
      const mode = SETTINGS.imageMode;
      const wantStageImage = hasImage && mode !== 'native';
      // Native mode stages nothing and renders no dcp tile: the image file is
      // handed to DSH's own pipeline through the seat owner prop onAddFiles,
      // the same documented entry the host's attachment view uses, so the host
      // renders its native tile/preview and lightbox (Task 3 image routing).
      // With no published seat or no File from the clipboard, fall through and
      // leave the paste to the host's own path untouched.
      const imgFile = imgItem && typeof imgItem.getAsFile === 'function' ? imgItem.getAsFile() : null;
      const handoff = mode === 'native' && imgFile ? ownerAddFilesFor(sid) : null;
      if (!wantStageText && !wantStageImage && !handoff) return false; // short/inline paste untouched

      e.preventDefault();
      (async () => {
        try {
          if (handoff) {
            handoff.onAddFiles([imgFile], new Set());
          }
          if (wantStageImage) {
            const rec = await handleImagePaste(e, cd, imgItem, sid);
            if (rec) await ownerAddTile(sid, rec, { composerEl, setDraft, draft });
          }
          if (wantStageText) {
            const name = SETTINGS.smartAutoNaming ? smartName(text) : ('paste-' + Date.now() + '.txt');
            const r = await stageText(sid, text, name);
            const first = firstLines(text, 2);
            const record = {
              name: r.filename, rel: r.rel, bytes: r.bytes, lines: r.lines, mime: 'text/plain',
              secret: SETTINGS.warnOnSecrets ? detectSecrets(text) > 0 : false, preview: first[0] || '',
              kind: TILE_KINDS.paste,
            };
            await ownerAddTile(sid, record, { composerEl, setDraft, draft });
          }
          if (SETTINGS.debug) console.debug('dsh-clean-paste staged paste for', sid);
        } catch (err) {
          // Fallback: keep the text inline so nothing is lost.
          if (text) insertAtComposer(composerEl, setDraft, draft, text);
          const copy = String((navigator.language || '').toLowerCase()).indexOf('zh') === 0 ? TILE_COPY.zh : TILE_COPY.en;
          showNotice(sid, /413|too large/i.test(String(err && err.message)) ? copy.tooLarge : copy.stageFailed);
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

      // Single-owner wiring: this composer's live draft access feeds the owner
      // (the only surface that receives inputActions — NOTES 1g), and every
      // draft the guard sees is noted for mention→tile reconciliation.
      useEffect(() => {
        // Registered even without a props session id (hero composer): the
        // default key '' is the fallback ownerController resolves to.
        ownerRegister(sessionId || '', {
          getDraft: () => draftRef.current,
          setDraft: typeof setDraft === 'function' ? setDraft : null,
        });
        return () => ownerUnregister(sessionId || '');
      }, [sessionId, setDraft]);
      useEffect(() => {
        if (sessionId) ownerNoteDraft(sessionId, currentDraft);
      }, [sessionId, currentDraft]);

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
    // SETTINGS — the Plugins page renders a bundle's own configuration through
    // `plugins.bundle.config`, keyed by the bundle's package name (see the
    // ui-plugin-manager README, "Configuration pages"). The frame, the value
    // fields and the staging model come from dsh-client-ui-primitives; the
    // values are staged over the Host-served `dsh-clean-paste` namespace and
    // written on Save, so a bundle that is off shows no form at all.
    // =================================================================
    const CONFIG_NS = 'dsh-clean-paste';
    const SETTINGS_NS = 'settings.dcp';

    // The primitives are a separate client package: resolve them once, and skip
    // the settings card (never the cards, viewer or paste guard) if they are not.
    let PRIMITIVES = null;
    try { PRIMITIVES = require('@deepseek-ai/dsh-client-ui-primitives'); } catch (e) { PRIMITIVES = null; }

    const SETTINGS_COPY = {
      en: {
        summary: 'Turn large pastes into workspace files, referenced by mention.',
        unavailable: 'The host does not serve these settings right now.',
        readOnly: 'This installation stores settings read-only.',
        save: 'Save', saving: 'Saving…',
        saveFailed: 'The host did not accept those values; they are kept for you to correct.',
        overridden: 'Overridden', reset: 'Reset', invalidValue: 'Not a valid value',
        charThreshold: 'Character threshold',
        charThresholdHint: 'A text paste longer than this becomes a file.',
        lineThreshold: 'Line threshold',
        lineThresholdHint: 'A paste with more lines than this becomes a file.',
        maxPasteBytes: 'Maximum paste size (bytes)',
        maxPasteBytesHint: 'Larger pastes stay inline with a notice.',
        saveDir: 'Save directory',
        saveDirHint: 'Workspace-relative folder for staged files. An absolute path is accepted when it sits inside the workspace.',
        imageMode: 'Image mode',
        imageModeHint: 'What happens to a pasted image.',
        imageModeNative: 'Native',
        imageModeNativeShort: 'Native',
        imageModeNativeHint: 'Keep the image in the message, the way the host already sends images.',
        imageModeFileAlways: 'Always save a file',
        imageModeFileAlwaysShort: 'Always file',
        imageModeFileAlwaysHint: 'Write every pasted image to img-<timestamp>.png in the save folder.',
        imageModeFileForNonVision: 'Save for non-vision models',
        imageModeFileForNonVisionShort: 'Non-vision',
        imageModeFileForNonVisionHint: 'Stages a file like "Always file": DSH does not document the model vision capability, so this mode cannot detect it yet.',
        browse: 'Browse…',
        browseHint: 'Pick the folder with the workspace directory chooser.',
        enableTextToFile: 'Convert large pastes to files',
        enableTextToFileHint: 'Off keeps every text paste inline.',
        smartAutoNaming: 'Smart file names',
        smartAutoNamingHint: 'Name a file from its first heading or detected language.',
        warnOnSecrets: 'Warn on secrets',
        warnOnSecretsHint: 'Badge pastes that look like they hold a key or token.',
        cleanupOnSessionDelete: 'Remove files on session delete',
        cleanupOnSessionDeleteHint: 'Delete staged files when their session is removed.',
        debug: 'Debug logging',
        debugHint: 'Write extra lines to the host log.',
      },
      zh: {
        summary: '把大块粘贴转成工作区文件，用提及引用。',
        unavailable: '宿主当前没有提供这些设置。',
        readOnly: '这个安装的设置是只读的。',
        save: '保存', saving: '保存中…',
        saveFailed: '宿主没有接受这些值；已保留供你修改。',
        overridden: '已覆盖', reset: '重置', invalidValue: '不是有效的值',
        charThreshold: '字符阈值',
        charThresholdHint: '超过这个长度的文本粘贴会存成文件。',
        lineThreshold: '行数阈值',
        lineThresholdHint: '超过这个行数的粘贴会存成文件。',
        maxPasteBytes: '最大粘贴体积（字节）',
        maxPasteBytesHint: '更大的粘贴保持内联并给出提示。',
        saveDir: '保存目录',
        saveDirHint: '存放暂存文件的工作区相对目录；位于工作区内的绝对路径也可以。',
        imageMode: '图片模式',
        imageModeHint: '粘贴的图片如何处理。',
        imageModeNative: '原生',
        imageModeNativeShort: '原生',
        imageModeNativeHint: '保持图片原样进入消息，与宿主现有的图片发送方式一致。',
        imageModeFileAlways: '总是存成文件',
        imageModeFileAlwaysShort: '总是存文件',
        imageModeFileAlwaysHint: '把每次粘贴的图片写成保存目录里的 img-<时间戳>.png。',
        imageModeFileForNonVision: '为非视觉模型存文件',
        imageModeFileForNonVisionShort: '非视觉时存文件',
        imageModeFileForNonVisionHint: '与"总是存成文件"相同：DSH 未提供模型视觉能力的文档接口，暂无法检测。',
        browse: '浏览…',
        browseHint: '用工作区目录选择器挑一个文件夹。',
        enableTextToFile: '把大块粘贴转成文件',
        enableTextToFileHint: '关闭后所有文本粘贴都保持内联。',
        smartAutoNaming: '智能文件名',
        smartAutoNamingHint: '按首个标题或识别出的语言命名文件。',
        warnOnSecrets: '疑似密钥时提醒',
        warnOnSecretsHint: '给可能含密钥或令牌的粘贴加标记。',
        cleanupOnSessionDelete: '删除会话时清理文件',
        cleanupOnSessionDeleteHint: '会话被移除时删除暂存文件。',
        debug: '调试日志',
        debugHint: '向宿主日志写更多行。',
      },
    };

    function settingsLabels(t) {
      return {
        unavailable: t('unavailable'), readOnly: t('readOnly'), save: t('save'),
        saving: t('saving'), saveFailed: t('saveFailed'),
      };
    }

    // A boolean staged as text: the primitives ship a number and a text spec only,
    // so a boolean needs the same shape with a permissive parse.
    function settingsBoolField(field) {
      const truthy = { 'true': true, '1': true, 'yes': true, 'on': true };
      const falsy = { 'false': true, '0': true, 'no': true, 'off': true };
      return {
        field,
        format: (value) => (value ? 'true' : 'false'),
        parse: (text) => {
          const key = String(text).trim().toLowerCase();
          if (key === '') return { kind: 'clear' };
          if (truthy[key]) return { kind: 'set', value: true };
          if (falsy[key]) return { kind: 'set', value: false };
          return undefined; // invalid
        },
      };
    }

    class DcpSettingsForm {
      constructor(scope) {
        const P = PRIMITIVES;
        this.form = new P.SettingsFormModel(scope, [
          P.settingsNumberField('charThreshold'),
          P.settingsNumberField('lineThreshold'),
          P.settingsNumberField('maxPasteBytes'),
          P.settingsTextField('saveDir'),
          P.settingsTextField('imageMode'),
          settingsBoolField('enableTextToFile'),
          settingsBoolField('smartAutoNaming'),
          settingsBoolField('warnOnSecrets'),
          settingsBoolField('cleanupOnSessionDelete'),
          settingsBoolField('debug'),
        ]);
        this.store = this.form.bind(() => this.projection());
      }
      projection() {
        const out = { ...this.form.shell() };
        for (const name of FIELD_NAMES) out[name] = this.form.field(name);
        return out;
      }
      // The frame reads `useDcpSettings`; the actions are its own callbacks.
      // `browse` is the folder button's handler, injected from registerSettingsCard
      // so the frame stays free of host services.
      inject(browse) { return { hooks: { dcpSettings: this.store }, browse, ...this.form.actions() }; }
      // Commit a value from outside the frame (the folder chooser writes it back).
      edit(name, text) { const a = this.form.actions(); return a.edit(name, text); }
      dispose() { try { this.form.dispose(); } catch (e) {} }
    }

    const FIELD_NAMES = [
      'charThreshold', 'lineThreshold', 'maxPasteBytes', 'saveDir', 'imageMode',
      'enableTextToFile', 'smartAutoNaming', 'warnOnSecrets', 'cleanupOnSessionDelete', 'debug',
    ];

    // A toggle row in DSH's own shape: the label and its hint stack on the left,
    // the host Switch sits on the right edge. `P.Switch` brings the host styling
    // (36x20, brand fill when checked) and follows both themes; the local switch
    // is only the fallback for a deployment without the primitives.
    function DcpSettingsToggle(props) {
      const { t, state, name, label, hint, disabled } = props;
      const field = state[name] || {};
      const checked = field.text === 'true';
      const set = (on) => { if (!disabled) props.onEdit(name, on ? 'true' : 'false'); };
      const toggle = () => set(!checked);
      const P = PRIMITIVES;
      const text = h('span', { className: 'dcp-settings-row-text', onClick: toggle },
        h('span', { className: 'dcp-settings-row-label' }, label),
        hint ? h('span', { className: 'dcp-settings-row-hint' }, hint) : null);
      if (P && P.Switch) {
        return h('div', { className: 'dcp-settings-row' }, text,
          h(P.Switch, {
            checked, disabled, label, title: hint || label,
            className: 'dcp-settings-row-switch',
            onChange: (v) => set(!!v),
          }));
      }
      return h('div', { className: 'dcp-settings-row' }, text,
        h('button', {
          type: 'button', role: 'switch', 'aria-checked': checked ? 'true' : 'false',
          'aria-label': label, disabled,
          className: 'dcp-switch' + (checked ? ' dcp-switch-on' : ''),
          onClick: toggle,
        }, h('span', { className: 'dcp-switch-knob' })));
    }

    // The save-folder row: the host's own text field keeps its label → input →
    // hint stack, and the chooser button sits beside it on the input row.
    // SettingsValueField puts its input 38px below the field top on this build,
    // so the offset is measured from the DOM rather than guessed — a theme or a
    // host change moves it with the field instead of leaving the button adrift.
    function DcpSettingsDirField(props) {
      const { t, disabled, valueField, onBrowse, theme } = props;
      const P = PRIMITIVES;
      const [offset, setOffset] = useState(38);
      useEffect(() => {
        let raf = 0;
        raf = requestAnimationFrame(() => {
          try {
            const box = document.querySelector('div:has(> #dcp-saveDir)');
            const input = document.querySelector('#dcp-saveDir');
            if (!box || !input) return;
            const measured = Math.round(input.getBoundingClientRect().top - box.getBoundingClientRect().top);
            if (measured > 0 && measured !== offset) setOffset(measured);
          } catch (e) { /* the default offset stands */ }
        });
        return () => cancelAnimationFrame(raf);
      }, []);
      const chooser = P && P.Button
        ? h(P.Button, {
            variant: 'ghost', size: 'md', disabled,
            icon: P.IconFolderOpenRegular ? h(P.IconFolderOpenRegular, { size: 16 }) : null,
            title: t('browseHint'), 'aria-label': t('browse'),
            onClick: () => { if (onBrowse) onBrowse(); },
          }, t('browse'))
        : h('button', {
            type: 'button', className: 'dcp-settings-browse', disabled,
            title: t('browseHint'), 'aria-label': t('browse'),
            onClick: () => { if (onBrowse) onBrowse(); },
          }, t('browse'));
      return h('div', { className: 'dcp-settings-dir', style: themeStyle(theme) },
        h('div', { className: 'dcp-settings-dir-field' }, valueField('saveDir', t('saveDir'), t('saveDirHint'))),
        h('div', { className: 'dcp-settings-dir-action', style: { marginTop: offset + 'px' } }, chooser));
    }

    function DcpSettingsCard(props) {
      const { t } = props;
      // The settings card lives outside the composer seat, so the --dcp-* token
      // variables the rail and viewer carry inline are not in scope here. Without
      // them every var(--dcp-…, fallback) silently takes the light-mode fallback
      // and dark theme renders near-black text on a near-black page.
      const [theme, setTheme] = useState(() => themeTokens());
      useEffect(() => {
        let tObs = null;
        try { tObs = watchTheme(() => setTheme(themeTokens())); } catch {}
        return () => { if (tObs) { try { tObs.disconnect(); } catch {} } };
      }, []);
      const state = props.useDcpSettings((s) => s);
      if (props.view === 'summary') return t('summary');
      const P = PRIMITIVES;
      const disabled = !state.writable;
      const field = (name) => state[name] || { text: '', overridden: false, invalid: false };
      const valueField = (name, label, hint) => h(P.SettingsValueField, {
        id: 'dcp-' + name, label, hint,
        overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidValue'),
        numeric: FIELD_NUMERIC[name] === true, disabled,
        ...field(name),
        onEdit: (text) => props.edit(name, text),
        onReset: () => props.resetField(name),
      });
      const toggles = [
        ['enableTextToFile', 'enableTextToFileHint'],
        ['smartAutoNaming', 'smartAutoNamingHint'],
        ['warnOnSecrets', 'warnOnSecretsHint'],
        ['cleanupOnSessionDelete', 'cleanupOnSessionDeleteHint'],
        ['debug', 'debugHint'],
      ];
      // imageMode is a closed set, so it gets a dropdown; the hint line follows
      // the selection instead of listing every option at once.
      const imageModeOptions = () => [
        { value: 'native', label: t('imageModeNative'), short: t('imageModeNativeShort'), hint: t('imageModeNativeHint') },
        { value: 'file-always', label: t('imageModeFileAlways'), short: t('imageModeFileAlwaysShort'), hint: t('imageModeFileAlwaysHint') },
        { value: 'file-for-non-vision', label: t('imageModeFileForNonVision'), short: t('imageModeFileForNonVisionShort'), hint: t('imageModeFileForNonVisionHint') },
      ];
      // DSH's own choice control for a closed set: `SegmentedControl` carries the
      // host styling, keyboard walking and both themes, and shows every option at
      // once. The hint line under it describes the selected one. A deployment
      // without the primitives falls back to a plain select.
      const selectField = (name, label, hint) => {
        const options = imageModeOptions();
        const current = String((state[name] || {}).text || options[0].value);
        const known = options.some((o) => o.value === current);
        const active = known ? options.find((o) => o.value === current) : null;
        const control = P && P.SegmentedControl
          ? h(P.SegmentedControl, {
              id: 'dcp-' + name, label, disabled,
              value: known ? current : options[0].value,
              options: options.map((o) => ({ value: o.value, label: o.short })),
              className: 'dcp-settings-segmented',
              onChange: (v) => props.edit(name, v),
            })
          : h('select', {
              className: 'dcp-settings-select', value: known ? current : options[0].value, disabled,
              'aria-label': label,
              onChange: (e) => props.edit(name, e.target.value),
            }, options.map((o) => h('option', { key: o.value, value: o.value }, o.label)));
        return h('div', { className: 'dcp-settings-row dcp-settings-row-col', style: themeStyle(theme) },
          h('span', { className: 'dcp-settings-row-label' }, label),
          control,
          h('span', { className: 'dcp-settings-row-hint' }, (active && active.hint) || hint));
      };
      // saveDir keeps the primitives' text field and gains a chooser button: DSH's
      // own directory flow (ui-workspace.pickDirectory), answered by the native or
      // the in-app Miller surface depending on the deployment. The alignment lives
      // in DcpSettingsDirField, which measures the field instead of guessing.
      const dirField = () => h(DcpSettingsDirField, {
        key: 'saveDir', t, disabled, valueField, theme, onBrowse: props.browse,
      });
      return h(P.SettingsForm, {
        labels: settingsLabels(t), state, onSave: props.save, onDiscard: props.discard,
      },
        h('div', { className: 'dcp-settings-toggles', style: themeStyle(theme) },
          toggles.map(([name, hintName]) => h(DcpSettingsToggle, {
            key: name, t, state, props, name, disabled,
            label: t(name), hint: t(hintName),
            onEdit: (n, v) => props.edit(n, v),
          })),
        ),
        valueField('charThreshold', t('charThreshold'), t('charThresholdHint')),
        valueField('lineThreshold', t('lineThreshold'), t('lineThresholdHint')),
        valueField('maxPasteBytes', t('maxPasteBytes'), t('maxPasteBytesHint')),
        dirField(),
        selectField('imageMode', t('imageMode'), t('imageModeHint')),
      );
    }

    const FIELD_NUMERIC = { charThreshold: true, lineThreshold: true, maxPasteBytes: true };

    function registerSettingsCard(ctx, cleanups) {
      if (!PRIMITIVES) {
        console.warn('[dsh-clean-paste] settings card skipped: dsh-client-ui-primitives is not resolvable');
        return null;
      }
      try {
        // Capture the disposer when the locale API offers one: without it an
        // HMR re-apply double-registers and the host logs a duplicate warning.
        const disposeLocale = ctx.locale.register(SETTINGS_NS, SETTINGS_COPY);
        if (typeof disposeLocale === 'function') cleanups.push(disposeLocale);
      } catch (e) { /* already registered */ }
      // The host serves the settings namespace under the BARE profile entry id
      // (the entry-model loader reports "<kind>:<id>"), so prefer a served name
      // that ends with our id and fall back to the patch-declared one.
      const servedNamespace = (fallback) => {
        try {
          const face = typeof ctx.configForms.describe === 'function' ? ctx.configForms.describe() : null;
          const snap = face && typeof face.getSnapshot === 'function' ? face.getSnapshot() : null;
          const list = snap && snap.view && Array.isArray(snap.view.namespaces)
            ? snap.view.namespaces.map((v) => v && v.ns) : [];
          if (list.indexOf(fallback) !== -1) return fallback;
          const prefixed = list.find((ns) => typeof ns === 'string'
            && ns.slice(ns.lastIndexOf(':') + 1) === fallback);
          return prefixed || fallback;
        } catch (e) { return fallback; }
      };
      const ns = servedNamespace(CONFIG_NS);
      let form = null;
      let registered = false;
      // DSH's own directory flow: ui-workspace owns pickDirectory(), answered by
      // the native chooser or the in-app Miller dialog depending on deployment.
      // The picked path is stored as-is; the host resolves it against the session
      // workspace when it stages a file.
      const pickDirectory = async () => {
        let picked = null;
        try {
          const svc = ctx.uiWorkspace;
          if (svc && typeof svc.pickDirectory === 'function') picked = await svc.pickDirectory();
        } catch (e) { picked = null; }
        const path = String(picked || '').replace(/\\/g, '/').replace(/\/+$/, '');
        if (path && form) form.edit('saveDir', path);
      };
      const serve = () => {
        if (registered) return;
        registered = true;
        form = new DcpSettingsForm(ctx.configForms.get(ns));
        cleanups.push(() => form.dispose());
        // The Plugins page declares plugins.bundle.config while it renders, so
        // the inject waits for that declaration and registers the card then.
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: CONFIG_NS, locale: SETTINGS_NS,
          inject: () => form.inject(pickDirectory),
        }, DcpSettingsCard));
      };
      // Ride both triggers once: the settings mirror may start serving the
      // namespace only later, and the slot may be declared before that.
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          if (ctx.configForms && typeof ctx.configForms.whileServed === 'function') {
            ctx.configForms.whileServed([ns], serve);
          }
          serve();
        }, 'dsh-clean-paste: settings card');
      } else {
        serve();
      }
      return form;
    }

    // =================================================================
    return {
      inject: ['slots', 'locale', 'configForms', 'fileDrag'],
      apply(ctx) {
        HOST_CTX = ctx; // kept for the client-side workspace lookup below
        const cleanups = [];
        // Styles first: every component below renders .dcp- classes that only
        // resolve once this tag is in the document.
        if (typeof ctx.effect === 'function') ctx.effect(injectStyles, 'dsh-clean-paste: styles');
        else cleanups.push(injectStyles());
        // Load settings from the host.
        loadSettings();
        // The Plugins-page configuration form (no-op when the primitives are absent).
        try { registerSettingsCard(ctx, cleanups); } catch (e) { console.warn('[dcp] registerSettingsCard threw: ' + (e && e.message)); }
        // Tile-row strings. Registered under the namespace the dock declares,
        // so props.t resolves; the package locale JSONs carry the same copy
        // under fully-qualified keys for the bundle-level store.
        try {
          reapplySafe('localeTiles', () => ctx.locale.register('dcp-tiles', TILE_COPY), cleanups);
        } catch (e) { console.warn('[dcp] locale register threw: ' + (e && e.message)); }

        // Gated verification/debug handle: when localStorage 'dcp:ownerDebug'
        // is '1' before load, the four owner operations are reachable without
        // a surface. Never exposed otherwise.
        try {
          if (typeof localStorage !== 'undefined' && localStorage.getItem('dcp:ownerDebug') === '1') {
            window.__dcp = {
              panelDebug: async (addr) => {
                const sr = ctx.get('sidebarRight');
                let res = null; let err = null;
                try {
                  res = sr && typeof sr.openResource === 'function' ? await sr.openResource(addr, { params: {} }) : 'no-openResource';
                } catch (e) { err = String((e && e.message) || e); }
                const col = document.querySelector('.vcssFG_rightbarCol, [class*="rightbarCol"]');
                return {
                  res: res && typeof res === 'object' ? JSON.stringify(res).slice(0, 160) : String(res),
                  err,
                  strip: col ? [...col.querySelectorAll('button')].map((b) => (b.textContent || '').trim().slice(0, 20)).slice(0, 10) : null,
                  pane: col ? (col.querySelector('[class*="paneBody"]') || {}).innerText || null : null,
                };
              },
              remove: (tile, opts) => ownerRemove(tile, opts),
              undo: () => ownerUndo(),
              clear: () => ownerClear(),
              convert: (tile) => ownerConvert(tile),
              rename: (tile, name) => ownerRenameTile(tile, name),
              attach: (sid) => ownerAttach(sid),
              tiles: (sid) => ownerTiles(sid || ownerSidOf()),
              undoDepth: (sid) => undoDepth(sid || ownerSidOf()),
              noteDraft: (sid, d) => ownerNoteDraft(sid, d),
              settings: () => SETTINGS,
              panelFace: () => panelFace,
              openPanel: (tile, sid) => openPanel(tile, sid || ownerSidOf()),
              closePanel: () => closePanel(),
              panelOpen: () => panelOpenName,
              svc: (name) => {
                const shape = (v, depth) => {
                  if (v === null) return 'null';
                  if (typeof v === 'function') return 'fn(' + (v.length) + ')';
                  if (depth <= 0) return typeof v;
                  if (v instanceof Map) return 'Map[' + Array.from(v.keys()).map(k => String(k)).join(',') + ']';
                  if (v instanceof Set) return 'Set[' + Array.from(v).map(k => String(k)).join(',') + ']';
                  if (Array.isArray(v)) return 'Arr[' + v.map(x => shape(x, depth - 1)).join(',') + ']';
                  if (typeof v === 'object') {
                    const o = {};
                    for (const k of Object.keys(v).slice(0, 40)) { try { o[k] = shape(v[k], depth - 1); } catch {} }
                    return o;
                  }
                  return typeof v + ':' + String(v).slice(0, 40);
                };
                const s = probeService(name);
                if (!s) return null;
                const o = {};
                for (const k of Object.keys(s)) {
                  try { o[k] = typeof s[k] === 'function' ? 'fn(' + (s[k].length) + ')' : shape(s[k], 2); } catch {}
                }
                return o;
              },
              svcCall: (name, fnName, ...args) => {
                let s = probeService(name);
                const parts = String(fnName).split('.');
                const last = parts.pop();
                for (const p of parts) { if (!s || typeof s !== 'object') return 'no-path'; s = s[p]; }
                if (!s || typeof s[last] !== 'function') return 'no-fn';
                try { return shapeRet(s[last].apply(s, args)); } catch (e) { return 'threw:' + (e && e.message); }
                function shapeRet(v) {
                  if (v === null || v === undefined) return String(v);
                  if (typeof v === 'object') { const o = {}; for (const k of Object.keys(v).slice(0, 20)) { try { const x = v[k]; o[k] = typeof x === 'object' && x ? Object.keys(x).slice(0, 8) : String(x).slice(0, 40); } catch {} } return o; }
                  return String(v).slice(0, 80);
                }
              },
              probe: () => {
                const r = {};
                try { r.hasGet = typeof ctx.get; } catch (e) { r.hasGet = 'err:' + e.message; }
                try { r.hasReflect = !!(ctx.reflect && typeof ctx.reflect.get === 'function'); } catch (e) { r.hasReflect = 'err:' + e.message; }
                try { r.hasInject = typeof ctx.inject; } catch (e) { r.hasInject = 'err:' + e.message; }
                try { r.tabs = !!probeService('sidebarRightTabs'); } catch (e) { r.tabs = 'err:' + e.message; }
                try { r.open = !!probeService('sidebarRight'); } catch (e) { r.open = 'err:' + e.message; }
                try { r.bs = !!probeService('betterSidebar'); } catch (e) { r.bs = 'err:' + e.message; }
                return r;
              },
            };
          }
        } catch {}

        // The rail lives in the composer's own attachment seat. The host renders
        // conversation.input.attachments INSIDE [data-composer-card] above the
        // draft editor with its own ComposerAttachments row at the default
        // priority; a second registration at that priority THROWS (slots
        // index.ts: "register at a different priority to shadow it (lowest
        // renders)"), so priority -1 takes the seat and the host's draft
        // attachments render in the same row. readFileDrag passes through the
        // registration's inject face exactly like the host's own registration.
        ctx.slots.inject('conversation.input.attachments', () => ctx.slots.register({
          name: 'conversation.input.attachments', id: 'dsh-clean-paste-attachments-rail',
          priority: -1, locale: 'dcp-tiles',
          inject: () => ({
            readFileDrag: ctx.fileDrag && typeof ctx.fileDrag.read === 'function'
              ? (transfer) => ctx.fileDrag.read(transfer) : undefined,
          }),
        }, DcpAttachmentsRail));

        // FALLBACK seat: conversation.input.dock renders in every composer
        // variant, but only while the attachments seat above is not live with
        // owner props (seatLive false) — the day the host changes that seat's
        // shape the dock row takes the rail back instead of the feature dying.
        // History: conversation.composer.dock looked like the better seat (it
        // renders inside [data-composer-dock], already carrying the composer's
        // width tokens) but the host renders it only when variant ===
        // 'composer'; the empty-session composer is variant 'inline'.
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock', id: 'dsh-clean-paste-cards', order: 10, locale: 'dcp-tiles',
        }, DcpDock));

        // Paste guard: receives the official inputActions.setDraft + useInput props.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'dsh-clean-paste-paste-guard', order: 100,
        }, DcpPasteGuard));

        // Collapsed card on a SENT user message (chain slot).
        ctx.slots.inject('conversation.chat.user.before', () => ctx.slots.register({
          name: 'conversation.chat.user.before',
          select: (owner) => (owner && owner.kind === 'user' ? 'user-row' : null),
        }, DcpUserBeforeCard));

        // Slide-over viewer (root overlay).
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'dsh-clean-paste-viewer', order: 900,
        }, DcpViewer));

        // Right-panel document faces: detect at runtime, never assume. Native
        // sidebar-right first, then the better-sidebar plugin service, then the
        // slide-over above as the last fallback (openPanel falls through on its
        // own). Services may not be provided yet when apply() runs: ctx.inject
        // defers the setup until they are (the functional form shipped tab
        // providers use), and openPanel retries lazily on first open so a face
        // that appears late still wins.
        try {
          if (!setupPanelFaces() && typeof ctx.inject === 'function') {
            // Arm each optional service SEPARATELY: cordis fires inject only
            // once every name in the list is present, so one combined list
            // would never fire where betterSidebar is absent (the clean
            // profile) even though the native seat appears a moment later.
            try { ctx.inject(['sidebarRightTabs'], () => { setupPanelFaces(); }); } catch {}
            try { ctx.inject(['betterSidebar'], () => { setupPanelFaces(); }); } catch {}
          }
          if (panelFace === 'overlay') {
            // Seats can also register without notifying (boot race): bounded
            // retry window so a late face still wins before first open.
            let panelFaceTries = 0;
            const panelFaceRetry = () => {
              if (setupPanelFaces()) return;
              if (++panelFaceTries < 20) setTimeout(panelFaceRetry, 250);
            };
            setTimeout(panelFaceRetry, 250);
          }
        } catch (e) { console.warn('[dcp] panel face detection threw: ' + (e && e.message)); panelFace = 'overlay'; }

        // Re-read settings if they change (volatile). Best-effort poll is avoided; we read once at boot.
        return () => { for (const c of cleanups) { try { c(); } catch {} } for (const c of panelCleanups) { try { c(); } catch {} } };
      },
    };
  },
});
