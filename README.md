# dsh-clean-paste

Turns large clipboard pastes into workspace files, shown as compact cards above the composer, and references them to the model by **mention** instead of expanding the text into the prompt. Feels like a native DSH feature: it uses the workspace, the mention system, and the Plugins-page Schema.

## What it does

- **Paste interception** — one delegated `paste` listener on `document` (catches the main and sidebar composers, including ones mounted later). `Ctrl/Cmd+Shift+V` bypasses (plain-text inline paste). A paste is converted only when it exceeds `charThreshold` **or** `lineThreshold`. Pasting into non-composer inputs is never touched.
- **Staging** — the text (or normalized image) is written immediately to `<workspace>/<saveDir>/` so it appears in mention autocomplete. Filenames are sanitized; `..` and absolute paths are forbidden; collisions resolve with `-2`, `-3`, …; pastes above `maxPasteBytes` fall back to an inline paste with a one-line notice. The `saveDir` line is added to the workspace `.gitignore` once, without touching other lines.
- **Mention, not expansion** — on send the full text is **never** expanded. The outgoing message carries the workspace-relative mention `@<saveDir>/<filename>` (quoted if the path has spaces) plus a short note (total lines, size, first 2 lines). The model resolves `@<path>` to the absolute path exactly once.
- **Cards** — scoped per composer and per session, persisted in `localStorage` as *drafts* (they survive session switches and reloads). Removing a chip deletes its staged file (awaiting an in-flight save first).
- **Images** — `bmp`/`tiff`/`webp` are normalized to PNG through an offscreen canvas (`createImageBitmap` → `canvas.toBlob('image/png')`). `imageMode`:
  - `native` — images stay native attachments (never staged);
  - `file-always` — saved as `img-<timestamp>.png`;
  - `file-for-non-vision` — saved as a file for non-vision models, native for vision models.
- **Smart naming** — first Markdown `#` heading, or an error class (`TypeError.log`), or a detected language extension (`.json .py .ts .sql .md`), otherwise `paste-<timestamp>.txt`.
- **Secret warning** — flags common key/token patterns (`sk-…`, `Bearer …`, `AKIA…`, `ghp_…`, private-key headers) with a subtle badge. **Warn only** — never blocks or alters content.
- **Viewer** — slide-over with an editable filename, line/byte stats, a monospaced editor with line numbers and debounced autosave to the staged file, an image preview, "Convert to inline text", "Copy mention" (copies the `@<saveDir>/<name>` form), close, and remove. Clicking a collapsed card in sent history opens the same viewer, read-only if the file was edited or removed since.

## Settings (Plugins page Schema)

| Field | Type | Default |
| --- | --- | --- |
| `enableTextToFile` | boolean | `true` |
| `charThreshold` | number | `1500` |
| `lineThreshold` | number | `30` |
| `smartAutoNaming` | boolean | `true` |
| `imageMode` | `native` \| `file-always` \| `file-for-non-vision` | `native` |
| `saveDir` | string | `.dsh/pastes` |
| `warnOnSecrets` | boolean | `true` |
| `cleanupOnSessionDelete` | boolean | `false` |
| `maxPasteBytes` | number | `5242880` |
| `debug` | boolean | `false` |

## Folder tree

```
dsh-clean-paste/
├─ package.json          # name, exports, dsh.bundle.patch, dsh.client
├─ cordis.patch.yml      # inserts the plugin row (config: {})
├─ index.js              # host entry: Schema (Config), web routes, agent/pre-step hook
├─ client.js             # client entry: cards (dock), collapsed card (chat.user.before), viewer (shell.overlay), paste interception, scoped CSS
├─ locale/
│  ├─ en.json
│  └─ zh.json
└─ README.md
```

## Backend entry (`index.js`)

- `export const Config` — the `@deepseek-ai/schemastery` Schema above, rendered on the Plugins page.
- `export const inject = ['workingDirectory', 'webServer']`.
- `apply(ctx, config)` registers host **web routes** (the client → host bridge, because the host `fs` service is **not** `@Remote`):
  - `POST /dsh-clean-paste/save` — stage a pasted **text** file;
  - `POST /dsh-clean-paste/save-image` — stage a pasted **image** (PNG bytes);
  - `GET  /dsh-clean-paste/read?session&name` — read a staged file back (text, or `imageBase64` + `mime` for images);
  - `POST /dsh-clean-paste/rename` — rename a staged file;
  - `POST /dsh-clean-paste/delete` — delete a staged file;
  - `GET  /dsh-clean-paste/config` — serve the settings.
- An `agent/pre-step` hook appends a short note to each staged-file mention in the outgoing user message (`[dsh-clean-paste:<name> N lines · size; first: '…' / '…']`) — it never expands the full text, and is idempotent.
- `cleanupOnSessionDelete` → on `session/deleted`, removes the session's `<workspace>/<saveDir>`.

The host process runs in Node, so it uses `node:fs/promises` directly. The native `dsh-fs` service has no byte-write and rejects binary (PNG) content, so it is unsuitable; `node:fs/promises` is the documented fallback. The absolute workspace path comes from `workingDirectory.get(sessionId)`.

## Client entry (`client.js`)

Registered into three slots:

- `conversation.input.dock` — **cards above the composer** (per composer, per session).
- `conversation.chat.user.before` (chain slot, `select: (owner) => …`) — a **collapsed card** on a sent user message that references a staged file.
- `shell.overlay` — the **slide-over viewer** (right-docked; the right-panel/tab registration path is unavailable to a plugin, so a root overlay is the documented fallback).

The session id is read from the DSH-rendered `data-conversation-session` (main) / `data-sidebar-right-session` (sidebar) attribute on each conversation container — a documented contract, re-read on session switch via a `MutationObserver` — with the `sessions` client service as a fallback. Cards are `localStorage` drafts keyed by session id, so they are plugin-owned (not session-log-derived) and survive reloads.

## Theming (one codebase, via `data-dcp-theme`)

All CSS is scoped under the `.dcp-` prefix and rendered as a React `<style>` element inside the dock and viewer (no host DOM rewrite, no hardcoded colors, the textarea layout is untouched).

- **Base theme** uses DSH's own `--dsw-alias-*` tokens.
- **Claude theme** is active when `document.body.hasAttribute('data-dsh-claude-style')` (i.e. `dsh-claude-style` is installed and enabled). Its tokens are read at runtime via `var(--dsh-claude-*, fallback)` — card, chip, border, radii, divider, hover, code font — falling back to the `--dsw-alias-*` values. The card shows a `PASTE` badge, filename, one-line preview, and `340 lines · 14 KB`, matching the Claude card radii and styling.

**Integration with `dsh-claude-style`** — it is a pure theme plugin that sets `data-dsh-claude-style` on `<body>` and defines `--dsh-claude-*` custom properties. `dsh-clean-paste` only *reads* those properties (it never edits the theme plugin's DOM or stylesheet). If `dsh-claude-style` is absent, the plugin falls back to DSH's native tokens automatically — no hardcoding.

## Mentions

A mention is `@` immediately followed by a workspace-relative path with no space (e.g. `@.dsh/pastes/paste-123.txt`; quoted as `@"…"` when the path contains spaces). DSH resolves it to an absolute path **at send time, exactly once** — so the plugin emits the workspace-relative mention and the model receives the correct absolute path with no double conversion. The mention is inserted into the Lexical composer via `document.execCommand('insertText', …)` on the focused composer input.

## Install (verified in Phase 1)

A profile is selected with `dsh web` / `dsh desktop`, or `--profile <p>`. Install a local bundle:

```
# web profile
dsh plugin --profile web add D:\Documents\deepseek-harness\default-workspace\dsh-clean-paste
# desktop profile
dsh plugin --profile desktop add D:\Documents\deepseek-harness\default-workspace\dsh-clean-paste
```

or, from inside this workspace, the `plugin_manager` tool: `action: install_bundle`, `target: D:\Documents\deepseek-harness\default-workspace\dsh-clean-paste` (requires approval; affects every session in the profile). **Restart DSH** after install; the profile has its own `node_modules` (`pnpm`). The Plugins → **Add plugin** panel can also install a local directory.

## Test checklist (run what you can; otherwise manual steps)

1. **Short paste stays inline** — paste < `charThreshold` and < `lineThreshold`; text lands in the composer, no card.
2. **Long paste becomes a card** — paste > `charThreshold` (or > `lineThreshold`); a card appears above the composer with the mention in the composer.
3. **Shift-paste bypasses** — `Ctrl/Cmd+Shift+V` pastes the long text inline (no card).
4. **Duplicate name** — paste the same content twice; the second file is `…-2`.
5. **Remove-before-send deletes the file** — remove a chip before sending; the staged file is deleted (and an in-flight save is awaited first).
6. **File appears in mention autocomplete** — the staged file shows up in the `@` autocomplete list.
7. **Sent message references the file, no full text** — send; the model message contains `@<saveDir>/<name>` + the short note, not the full paste.
8. **Mention resolves once** — the path is resolved exactly once (no double conversion).
9. **Image paste** — with `imageMode: file-always`, pasting a screenshot saves `img-<ts>.png` and a card with a preview appears.
10. **Works with `dsh-claude-style` absent** — base theme, DSH tokens, no errors.
11. **Works with `dsh-claude-style` present** — Claude tokens applied (card radii/badge/preview).
12. **Works with no workspace set** — staging reports "no workspace" and the paste falls back inline.
13. **Works over plain `http://` LAN** — the host web routes are same-origin; no HTTPS requirement.
