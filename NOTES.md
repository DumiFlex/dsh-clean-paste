# dsh-clean-paste — Phase 1 inspection notes

Findings from inspecting the running DSH deployment (v0.2.2-rc.5). These drive Phases 2–4.
Rule applied throughout: only documented SDK/hosts/slots/services are used; every gap has a fallback below.

## Environment
- Profile: `desktop`. `PROFILE_DIR = D:\.dsh\profiles\desktop` (installed bundles live in `D:\.dsh\profiles\desktop\node_modules`).
- `INSTALL_DIR = D:\Program Files\DSH NEXT\resources\app.asar` (host runtime + web app). Unpacked sibling `…\app.asar.unpacked`.
- Node runtime for ASAR reads: `ELECTRON_RUN_AS_NODE=1 "D:\Program Files\DSH NEXT\DSH NEXT.exe" -e "..."` (file-arg scripts and some `-e` forms fail silently; use `-e` with forward-slash paths).
- GUI: `http://127.0.0.1:17837`. Working dir: `D:\Documents\deepseek-harness\default-workspace`.
- dsh-doc skill (authoritative plugin/SDK docs): `D:\Program Files\DSH NEXT\resources\app.asar.unpacked\node_modules\@deepseek-ai\dsh-agent-preset\skills\dsh-doc` (`references/*.md`, `templates/decoration/*`).

## 1a — Plugin SDK / Cordis
- A plugin is a folder with:
  - `package.json`: `{ name, version, private:true, type:"module", exports: { ".":"./index.js", "./client":"./client.js", "./locale/*.json":"./locale/*.json", "./icon":"./icon.svg" }, files:[...], dsh: { bundle:{ patch:"./cordis.patch.yml" }, client:{ platform:"web", immediately:true, inject:[<client pkg names>] } } }`.
  - `cordis.patch.yml`: `- insert:` / `- id: <rowId>` / `  name: '<package-name>'` / `  config: {}`.
  - host `index.js`: `export function apply(ctx, config) {}` (+ optional `export const Config`, `export const inject`). Register resources in `apply` via `ctx.effect/ctx.on`, return a cleanup.
  - client `client.js`: `window.__ModuleLoader__.load({ id: '<package-name>', factory(require){ const React=require('react'); ... return { inject:['slots'], apply(ctx){ ctx.slots.inject('<slotKey>', () => ctx.slots.register({name, id, order}, Component)); } }; } })`.
- **Schema settings on the Plugins page**: `import { Schema } from '@deepseek-ai/schemastery'`; define the schema in the host plugin, declare `export const Config`, and patch the row `config: {}`. The Plugins page renders the settings from that schema (the config editor is schemastery-backed). Editing a non-volatile field restarts the plugin; a `.volatile()` field updates in place (read via `config.field.get()`).
- **Shipping client (WebUI) code + CSS**: client module loads via `window.__ModuleLoader__.load`. CSS is registered inside `apply` via `ctx.effect`/`ctx.on` returning a cleanup, or rendered as component-local `<style>`; scope under a `.dcp-` prefix; use ONLY `--dsw-alias-*` tokens (read at runtime, never hardcode). Do NOT read another plugin's DOM/stylesheet/source.
- **Install commands (both profiles)**: `dsh plugin --profile <p> add <npm-pkg | local-dir | pkg@ver | git-url>`, with `--profile desktop` or `--profile web`; restart DSH after install. Equivalent: `pnpm install <dir>` inside the profile dir + add the row to the profile's `cordis.patch.yml`. Or `plugin_manager install_bundle` (abs dir; needs approval).

## 1b — DSH internals
- **Mention autocomplete file list**: host Service `fileReferences.list(agent, query, signal): Promise<FileReferenceCandidate[]>`. The composer's `activeAtToken(line, col)` extracts the `@`/`@"` token at the cursor and queries `fileReferences`. Source: `dsh-file-reference/lib/types/grammar.js` + `lib/index.js` (in the ASAR).
- **Attachments / attachment shelf**: client slot `conversation.input.attachments` (single, session-maybe) = "draft-attachment rail and drop target". Host Services `attachments` (`saveFile`, `saveFileStream`, `readImage`, `readFileStream`, `fileHostPath`, `admitPromptContent`) and `fileUploads` (`upload`, `uploadStream`, `bindPrompt`, `retirePrompt`) store attachments keyed by session — these are NOT workspace files. A pasted file must be written into the workspace (via `fs`) to appear in mention autocomplete.
- **Workspace file read/write API**: host Service `fs`:
  - `resolve(path, opts?: { cwd, signal }): Promise<FsTarget>` (dsh-fs index.ts:149). `FsTarget = { targetKey, displayPath }`.
  - `writeText(target, content, expected?, signal?, sandboxPolicy?): Promise<FsWriteOutcome>` (index.ts:283). `expected?` = `{kind:'createIfAbsent'}` or `{kind:'replaceIfVersion', version}`; omit → unconditional create-or-overwrite.
  - also `readText`, `streamText`, `readBytes`, `readByteRange`, `listDir`, `stat`, `editText`, `patchText`, `deleteFile`, `moveFile`.
  - **`fs` is NOT `@Remote`** → the WebUI client cannot call it directly. The client reaches it through a host `webServer` route registered by our host entry.
- **Hook that runs before a message is sent**: host event `agent/pre-step` (waterfall), payload `{ agent, messages: UserMessage[], turn, step, signal, modelSelection }`; a listener rewrites the messages entering the step and returns `{...decision, messages}` (must spread the decision). This is the pre-send rewrite point.
- **Hook when a user message is rendered**: client slots `conversation.chat.node` (keyed by `ChatNodeKind`, includes `user`) = "final Chat node renderer", and `conversation.chat.user.before` (chain, session) = "message-source decoration owned/rendered by the user Node entry". The latter is the right hook for a collapsed card inside the sent user message.

## 1c — Mention resolution (exact)
- A mention is **literal text**: `@<path>` (plain) or `@"<path>"` (when the path has whitespace).
- While typing: `activeAtToken(line, cursorCol)` (dsh-file-reference/lib/types/grammar.js) returns the token at the cursor. Regexes: `/(?:^|\s)(@"([^"]*))$/u` (quoted) and `/(?:^|\s)(@([^\s]*))$/u` (plain); `@` must be at line start or after whitespace (an `@` inside an email is NOT a trigger).
- `formatFileMention(candidate, preserveQuote)`: file → `@${path}` (no whitespace) or `@"${path}"` (whitespace); directory → trailing `/`, quoted form `@"${path}` with the quote left open. A path with a control char or `"` is rejected.
- **At send, the literal text is placed in the model prompt** together with the fixed guidance `FILE_REFERENCE_PROMPT` (dsh-file-reference/lib/index.js), which is exactly:
  > "Tokens prefixed with @ are paths the user explicitly referenced. Relative paths resolve from the workspace root; absolute paths identify files or directories on the host. A trailing slash marks a directory: list it when its contents matter. Anything else is a file: use the read tool when its contents are needed, and do not claim to have inspected it before reading. @\"...\" quotes a path containing spaces."
- **Conclusion for the plugin:** there is no structured composer-state token and no host-side text rewrite of the mention. The model resolves the relative path from the workspace root. Programmatic insertion of the literal `@<saveDir>/<filename>` text converts **exactly once**, identically to a user-typed mention. So the plugin emits `@<saveDir>/<filename>` (`saveDir` is workspace-relative with no whitespace → plain `@` form, no quotes). No double conversion.

## 1d — dsh-claude-style
- **Runtime detection**: the active body has attribute `data-dsh-claude-style` (from `skin.json`: `bodyAttr: "data-dsh-claude-style"`, `accent: "#d97757"`, `package: "dsh-claude-style"`, `wiring.id: "ui-skin-claude-style"`). So: `document.body.hasAttribute('data-dsh-claude-style')`.
- **Relevant tokens** (read at runtime via `var(--...)` with fallbacks; 332 `--dsh-claude-*` vars, 657 `.dsh-claude-*` classes exist):
  - `--dsh-claude-card: #ffffff` (card fill), `--dsh-claude-chip: #f9f9f9` (chip fill), `--dsh-claude-billing-card-border: 1px solid var(--dsw-alias-border-l1)`, `--dsh-claude-billing-card-radius: 10px` (card radius), `--dsh-claude-run-color` (accent, a `color-mix` of `--dsw-alias-brand-primary`), `--dsh-claude-divider: rgba(22,22,22,.05)`, `--dsh-claude-table-head: #f4f4f4`, `--dsh-claude-hover-bg: rgba(6,6,6,.08)`, `--dsh-claude-inline-code-bg: rgba(6,6,6,.05)`, `--dsh-claude-inline-code-fg: #161616`, `--dsh-claude-font-code: "Anthropic Mono Web","Anthropic Mono Variable","Anthropic Mono","JetBrains Mono"`, `--dsh-claude-font-prose` (serif prose font), `--dsh-claude-link` / `--dsh-claude-link-hover`, `--dsh-claude-context-attachment: #009e7d`.
  - Radii in use: 4, 6, 7, 8, 10, 11, 12, 13, 14, 16, 18 px, and `9999px` (pills).
- **Relevant DOM classes** to match the look: `.dsh-claude-chip` (chip); `.dsh-claude-file-{root,row,title,stat,suffix,summary,leading,link,io,io-label,io-divider}` (file/attachment cards); `.dsh-claude-active-shelf-{trigger,actions,trigger-icon}` (attachment shelf).
- We never copy these classes/values; we read the tokens at runtime with fallbacks and mirror the *structure* (PASTED badge, filename, one-line preview, "N lines · KB", 10px radius, 1px border).

## 1e — dsh-better-sidebar / native right panel
- `dsh-better-sidebar` (installed in this profile) exposes **`ctx.betterSidebar` to every plugin** with five extension points: `registerTab`, `registerFileViewer`, `registerFileIcon`, `registerFileAction`, `registerTabAction` (its README "Plugin Ecosystem" section). To register a right-sidebar tab:
  ```js
  export const inject = ['betterSidebar'];
  export function apply(ctx) {
    ctx.effect(() => ctx.betterSidebar.registerTab({
      id: 'my-plugin:db', title: 'Database',
      component: ({ scope }) => <View sessionId={scope.sessionId} />,
    }));
  }
  ```
  The full integration guide is `docs/external-plugin-guide.md` (GitHub only; not in the installed package).
- The native right panel is also reachable from the WebUI via client service `layout.openRightbar(track, fullscreen)` / `layout.closeRightbar()`.
- **If `dsh-better-sidebar` is not installed**: fall back to a right-docked slide-over rendered into client slot `shell.overlay` (list, root — "frame-wide floating layer, above every column, outside their scroll containers"). Our plugin must work with or without better-sidebar, so it registers a tab when `ctx.betterSidebar` exists and uses the slide-over otherwise.

## 1f — Need / found API / fallback

| Need | Found API (where) | Fallback if missing |
| --- | --- | --- |
| Schema settings on Plugins page | `import { Schema } from '@deepseek-ai/schemastery'` + `export const Config` + cordis row `config: {}` (1a) | Always available; keep defaults in code |
| Persist plugin config host-side | `ctx.configEditor.edit` / `ctx.config` (host SDK) | Defaults in code; read `config.field.get()` for volatile |
| Ship client React + CSS | `client.js` via `window.__ModuleLoader__.load`; CSS via `ctx.effect`/`ctx.on` or `<style>`, `.dcp-` prefix, `--dsw-alias-*` tokens (1a) | Always available |
| Write staged file into workspace | host `fs.resolve` + `fs.writeText` called from a host `ctx.webServer.register` POST route (1b) | `fs` is not `@Remote`; webServer route is the bridge — no alternative write path |
| Read staged file back (viewer) | host `fs.readText` via the same webServer route | `workspaceFiles.read` (`@Remote`) as backup read |
| Mention autocomplete picks up the file | `fileReferences.list(agent, query)` (host) — the file must be in the workspace (1b) | None; writing to the workspace IS the mechanism |
| Intercept pastes | one delegated `document` `paste` listener + `MutationObserver` for later-mounted composers (main + sidebar); `ClipboardEvent.clipboardData` only (DOM) | Always available (browser API) |
| Convert on send without expanding | put literal `@<saveDir>/<filename>` + short note into the outgoing message (1c); optionally host `agent/pre-step` rewrite | literal mention text → one conversion, no host rewrite needed |
| Collapsed card on the sent user message | client slot `conversation.chat.user.before` (chain) / `conversation.chat.node` (1b) | pre-send: `conversation.input.overlay` near the composer |
| Draft cards above the composer | client slot `conversation.composer.dock` (list, session) (1b) | `conversation.input.overlay` |
| Viewer (right panel) | `ctx.betterSidebar.registerTab` when `dsh-better-sidebar` present (1e) | right-docked slide-over via client slot `shell.overlay` (1e) |
| Detect Claude style | `document.body.hasAttribute('data-dsh-claude-style')`; read `--dsh-claude-*` via `var()` with fallbacks (1d) | fall back to DSH `--dsw-alias-*` tokens (no hardcode) |
| Delete staged file on chip remove | host `fs.deleteFile` via the webServer route (1b) | webServer route; if unavailable, leave the orphan and warn once |
| Add `saveDir` to workspace `.gitignore` once | host `fs.readText`/`editText` on `.gitignore` via the webServer route (1b) | webServer route |
| Install for both profiles | `dsh plugin --profile web add dsh-clean-paste` and `dsh plugin --profile desktop add dsh-clean-paste` (local dir or published pkg); restart (1a) | `pnpm install` in the profile + add the `cordis.patch.yml` row |

## 1g — Runtime confirmations against the installed build (`resources/app.asar`)

Verified in the shipped DSH build, not assumed:

- `conversation.input.left` is `{ kind: 'list', scope: 'session' }` ("Compact controls at the left of the composer tool row"). The owner renders it as `renderSlot('conversation.input.left', {})`; scope `session` contributes the **standard props** `useConversation`, `useInput`, `inputActions` (from `ui-conversation`). So a component registered there really does receive `useInput` and `inputActions` — that is where the paste guard lives.
- `InputState.draft` is `readonly draft: string` → `useInput((s) => s.draft)` yields the plain draft text. `InputActions.setDraft(text: string)` exists (an overload also takes a structured `DraftInput`).
- The composer projects `@…` occurrences into `ReferenceChipNode` decorators through its own lexicon (`lexicon: ReadonlyMap<'/' | '@', readonly string[]>`), i.e. the conversion happens when the draft is projected — so text inserted programmatically through `setDraft` converts **exactly once**, identical to typing. This confirms 1c.
- `preventDefault()` alone is NOT enough on paste: the editor keeps its own paste handler and inserts the text anyway. `e.stopPropagation()` from the capture-phase `document` listener is required (the same pair dsh-file-upload uses).
- `agent/pre-step` is a waterfall: `const decision = await next()` (no arguments), iterate `decision.messages`, and return `{ ...decision, messages }`. Returning unresolved Promises in `messages` corrupts the decision and fails the turn ("session.snapshotEvents is not a function").
