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
- `agent/pre-step` is a waterfall: `const decision = await next()` (no arguments), iterate `decision.messages`, and return `{ ...decision, messages }`. Returning unresolved Promises in `messages` corrupts the decision and fails the turn.

## 1h — Session → workspace resolution (found in the field, 2026-12-09)

Symptom in the live GUI: `POST /dsh-clean-paste/save` returned
`500 {"ok":false,"error":"session.snapshotEvents is not a function"}` for every
session id, so every long paste fell back to inline text.

- `ctx.workingDirectory.get(x)` expects an **object** that carries
  `.snapshotEvents` (an agent's `session`), not an id string. Passing a string
  throws synchronously, so a `.catch` on the returned promise never helps.
  Evidence: `@alpacachen\dsh-kanban\workflow\index.js:2771`
  `const cwd = ctx.workingDirectory.get(exec.agent.session)`, then
  `:2772` `ctx.workspaceRegistry.resolveByPath(cwd)`;
  `@changfenhuang\dsh-genui\lib\index.js:11407-11408`
  `ctx.reflect.get("workingDirectory")` + `await workingDirectory.ensure(agent, signal)`.
- The live session is reachable by id: `ctx.sessions.get(sessionId)` returns an
  object with `.snapshotEvents()`, `.header` and `.id`
  (`dsh-better-sidebar\lib\index.js:6967,7251,8262,9343,9931`). No `inject`
  entry is needed for it — better-sidebar uses `ctx.sessions` while its
  `export const inject` lists only `['tools','skills']`-style entries, i.e. it
  is a root-level service. `dsh-clean-paste` therefore declares
  `inject = ['workingDirectory','webServer','sessions']` — see 1j: the Cordis
  service proxy throws unless every `ctx.*` service is listed.
- The session workspace root is `session.header.cwd`
  (`@kenz1117\dsh-engram\lib\index.js:16810-16811` `function sessionCwdOf(exec)`
  → `exec.agent?.session?.header?.cwd`, and `:20203 function sessionCwd(session)`).
- `payload.agent.session` in a hook is the session OBJECT, not an id; the id is
  `String(agent.session.id)` (engram `:17002,17668,18046`).

Fix: `workspaceFor()` now tries `ctx.sessions.get(id)` (also with the `session-`
prefix stripped, since the DOM attribute `data-conversation-session` carries
`session-<uuid>`) → `session.header.cwd` → `workingDirectory.get(object)`, all
inside `try/catch`, returning `''` when nothing resolves.

## 1i — Session lifecycle events (no `session/deleted`)

The installed build exposes `session/created`, `session/event` and
`session/disposed` (the last passing the session object) — see
`@changfenhuang\dsh-genui\lib\index.js:10639,10712,10716`,
`@kenz1117\dsh-engram\lib\index.js:21416-21503`,
`dsh-open-artifacts\lib\index.js:4542`. There is **no** `session/deleted`.
Fallback for `cleanupOnSessionDelete`: listen on `session/disposed` and read
`session.id`. Note the semantic gap — disposal is not provably the same moment
as a session delete; the setting is off by default, so the risk stays opt-in.

## 1j — Host services must be declared in `export const inject`

Live evidence (`POST /dsh-clean-paste/probe` on the running host):
`{"ok":false,"error":"cannot get property \"sessions\" without inject"}`.
Cordis hands out `ctx.<service>` through a proxy that throws unless the plugin
declares that service in its `inject` list — a `try/catch` around the read does
**not** help, because the throw happens on property access inside the guarded
expression and the fallback path (`workingDirectory.get`) then needs its own
declaration too. `index.js` therefore declares all three:

```js
export const inject = ['workingDirectory', 'webServer', 'sessions'];
```

Consequence for `/save`: before the declaration the workspace resolved to `''`
and every route answered `500 { ok:false, error:'no workspace' }`, so nothing
was ever staged and the client silently fell back to an inline paste.

## 1k — Re-installing a linked plugin does NOT re-import the host entry

`plugin_manager remove_bundle` + `install_bundle` on a local directory links the
same path, and Node's ESM cache is keyed by resolved URL — the host re-runs
`apply()` on the **already-loaded module object**. Two symptoms proved it:

1. `install_bundle` right after `remove_bundle` reported
   `webserver: duplicate exact route "/dsh-clean-paste/config"` (the surviving
   registrations of the old instance plus the new ones). `index.js` now wraps
   `webServer.register` and tolerates only that message.
2. `GET /dsh-clean-paste/config` answered **without** the `build: 3` marker that
   the file on disk sends (`index.js:272`), while `index.js:83` already carried
   `export const inject` — i.e. the serving code predated both edits.

Marker rule used for diagnosis: `/config` returning `build: <n>` proves the
running host holds the file whose handler sends that marker; a missing marker
means a stale host copy. Host mtimes vs. process start also settled it
(`index.js` 12:47 vs. DSH NEXT processes 10:20).

**Rule: after any host-entry (`index.js`, `package.json` `dsh` block) change, a
full DSH NEXT restart is required before testing.** Client-entry (`client.js`)
changes are picked up by a page reload.

## 1l — The settings card renders for real (verified live)

Plugins → "View Clean paste" shows 5 toggles (`dcp-settings-toggle`) and five value
fields carrying our ids — `#dcp-charThreshold` 1500, `#dcp-lineThreshold` 30,
`#dcp-maxPasteBytes` 5242880, `#dcp-saveDir` .dsh/pastes, `#dcp-imageMode` native.
So `plugins.bundle.config` keyed by the bundle's package name works, and the values
come from the host-served namespace rather than from the client defaults.

## 1m — No choice field exists in dsh-client-ui-primitives

`app.asar/node_modules/@deepseek-ai/dsh-client-ui-primitives/lib/index.js` (599 KB)
exposes only `settingsNumberField` and `settingsTextField`; every value row in the
card goes through `P.SettingsValueField` (`client.js:901-908`), which owns the
overridden / invalid / reset affordances. `imageMode` therefore stays a text field
with the hint "native, file-always, or file-for-non-vision" — the documented
fallback for an enum, since a hand-rolled `<select>` would lose that styling and
its validation. Scanning note: `process.noAsar = true` makes `app.asar` itself
ENOTDIR; leave asar support on to readdir inside it.

## 1n — Seat change: the rail lives in `conversation.input.attachments` (Task 1, 2026-12-09)

The host renders the attachment seat INSIDE the composer card, above the draft
editor: `ui-conversation/src/client/skeleton/InputBar.tsx:471-483` calls
`renderSlot('conversation.input.attachments', {...})` unconditionally, with the
owner props `{ attachments, canAcceptDrop, onAddFiles, onRemoveAttachment,
uploads, onRetryFile, uploadFailureText, dropLimits? }` (contract:
`contract/slots.ts` `ComposerAttachmentsOwnerProps`) plus locale `t`. The host's
own row (`ui-attachment/client/ComposerAttachments.tsx`) registers at the
DEFAULT priority, and a second registration at an occupied priority THROWS
(`ui-slots/src/index.ts:1274-1303`: "register at a different priority to shadow
it (lowest renders)"). Therefore the plugin registers at `priority: -1` — the
lowest priority renders, the host's row is shadowed, and the draft attachments
are rendered by the plugin's rail in the SAME row as the paste tiles.

- `readFileDrag` is not part of the owner props: it arrives through the
  registration's `inject` face, exactly like the host's own registration
  (`inject: () => ({ readFileDrag })`), so the module declares `fileDrag` in
  its client `inject` list and reads `ctx.fileDrag.read` per registration.
- **Fallback gate (feature can never die on a host shape change):** the rail
  component feature-detects the owner props at render (`Array.isArray(
  props.attachments) && typeof props.onRemoveAttachment === 'function'`) and
  publishes a module-level seat-liveness flag (`setSeatLive` +
  `useSyncExternalStore`). `conversation.input.dock` (which renders in every
  composer variant) stays registered but renders nothing while the flag is
  true; the day the attachments seat's shape changes, the dock row takes the
  rail back. Both components share the same tile/row markup.
- Drop invitation: the mounted view owns the document-level drag listeners
  (host `ui-attachment/client/drop-events.ts` behaviour copied: depth counter,
  `dropEffect` copy/none, `application/x-dsh-file` token drag only over
  `[data-composer-card]`, `webkitGetAsEntry().isDirectory` collection).
  `FILE_DRAG_TOKEN_TYPE` is a documented constant copied from
  `dsh-util-file-drag/src/index.ts:6`, not an invented API.

Decisions where the plan/host were silent (documented fallbacks, no invented APIs):

- **No lightbox for image tiles.** The host uses `ImageLightbox` from
  `dsh-client-ui-primitives`, which is not on the documented plugin surface
  (practices.md forbids importing other packages' internals). Image tiles keep
  the thumbnail + refusal tooltip + retry/progress behaviour only.
- **Drop mask without the host SVG illustration.** The host `DropOverlay`
  fills a hand-drawn SVG with hardcoded hex, which the no-hardcoded-hex
  constraint forbids; the mask keeps structure (fixed layer, card, title,
  description) with theme-token colours only.
- **`dropLimits` description is numbers-only** (`"N · SIZE"`): the locale `t`
  has no interpolation parameters, so a localized sentence with arguments is
  not expressible.
- **Host CSS classes are never copied**; everything stays under `.dcp-` with
  `--dsh-claude-*` / `--dsw-alias-*` tokens read at runtime with fallbacks.

## Visual pass (2026-12-09, after the single-owner rail commit)

- **Viewer Escape-to-close fix.** The overlay's `onKeyDown` Escape handler never
  fired because focus stays on the tile that opened the viewer; added a
  document-level capture `keydown` effect while the viewer is open
  (`client.js`, viewer component) that closes on Escape and stops propagation.
  Verified: viewer open → Escape → overlay gone (`closedByEsc: true`).
- **Rail placement = inside the composer card** at the `conversation.input.attachments`
  seat, sharing one row with the host's own attachment tiles. Measured parity:
  owner tile 78×78, radius 10px, gap 8px — identical to host tiles; long names
  ellipsize (`scrollWidth 125 > clientWidth 60`, `text-overflow: ellipsis`) and
  never push siblings. The composer **card box does grow** when tiles appear
  (empty `[143.5,815,688,94]` → ten tiles `[143.5,535,688,374]`), but the host's
  own attachment alone grows it the same way (`[143.5,757,688,152]`): growth is
  DSH's native seat behaviour, not a rail defect. The rail never overlaps the
  textarea, send button or toolbar (gaps ≥ 2px measured); a portal tray above
  the card was rejected because no such slot exists in the bundle and diverging
  from host placement would break the same-row parity requirement.
- **Hover tools probe caveat.** `getComputedStyle(...).opacity` read right after
  a synthetic mouse move sometimes returns `0` although the screenshots show the
  pencil/× visible and in-bounds; trust the screenshots (`docs/screenshots/
  claude-*-hover.png`), not that single probe.
- **Theme coverage limits.** The `dsh-claude-style` skin plugin is included via
  the profile's `ui-skin-claude-style` seat; `body[data-dsh-claude-style]` is
  only its build-id marker, and removing it at runtime half-disables the skin
  (skin CSS stops applying while its DOM stays → composer seat collapses,
  `scrollBody clientHeight 0`, card clipped out of view). There is no GUI on/off
  toggle (Settings → Claude Style → Appearance has none; Built-in plugins does
  not list it), so **DSH default-skin light/dark screenshots are unreachable
  without editing `cordis.patch.yml` and restarting the host** — out of scope.
  Shipped set: `docs/screenshots/claude-{settings,empty,one,many,hover,scroll,
  viewer}.png` (skin light) and `claude-dark-*.png` (skin dark appearance).
- **Skin-dark attachment chips are light-surfaced for host AND owner tiles
  alike** (white chip on dark card): the skin does not restyle attachment chips;
  the rail matches the host chip exactly, so this is upstream behaviour, not a
  rail regression.
- **Scroll behaviour.** Rail overflows with 10+ tiles (`scrollWidth 856 >
  clientWidth 646`); edge arrows appear conditionally and the right arrow
  scrolls (`scrollLeft 0 → 3` after click); no clipping of the composer.


## 1o — Fresh-eyes audit (2026-12-09): host-territory findings and audit notes

- **Dark-mode settings-card token leak — fixed in `client.js`, not host territory.**
  The settings card and the collapsed sent-history card were the only `.dcp-`
  surfaces that did not carry the inline `themeStyle(theme)` variables, so every
  `var(--dcp-label,#111)` / `var(--dcp-label2,#555)` silently took the light
  fallback: on the dark bundle page the toggle labels measured contrast **1.04**
  and the hints **2.45** (near-black on near-black). Fix: `DcpSettingsCard`,
  `DcpSettingsDirField` and `DcpUserBeforeCard` now hold their own theme state
  and set the variables inline, same pattern as the rail dock and the viewer.
  Re-measured after the fix: dark labels **17.45**, hints **12.11**, light card
  minimum **5.80**, zero pairs below 4.5 in either appearance.
- **Host primitive ON-switch fill is light-mode in dark on the bundle page —
  NOT fixed (host territory).** On the plugin bundle detail page in dark
  appearance every ON `[role="switch"]` track computes to `rgb(249,250,251)`
  with a dark knob — including the host's own switches (Components "Running"
  toggle, uninstall row), while OFF tracks compute correctly dark
  (`rgba(255,255,255,0.16)` + grey knob). Our switches inherit the primitive's
  styling identically; overriding host primitive CSS from plugin CSS would
  violate the `.dcp-` scoping rule. Recorded, not worked around.
- **Segmented control verified, not a defect.** Dark: active tab text
  `rgb(249,250,251)` on the `rgb(35,35,36)` container, inactive
  `rgb(207,211,214)`; both clear 4.5:1 comfortably.
- **Collapsed sent-history card click test not run live.** It only renders after
  a real user message referencing a staged file is sent in the live session;
  sending one was out of scope for a visual audit. The code path was verified by
  reading (`DcpUserBeforeCard` onClick -> `setStore({ viewer: { …, readOnly: true } })`)
  and the same viewer was live-tested through a tile (open, Escape-to-close).
  The card now carries its theme tokens inline (fix class above).
- **Synthetic multi-line `ClipboardEvent` paste duplicates inline inserts.**
  A programmatically dispatched `ClipboardEvent` with a `DataTransfer` left the
  draft with repeated inline copies; a native Ctrl+V paste is clean (draft = a
  single mention). Test-harness artifact, not a product defect; audit
  screenshots use native paste.
- **Orphan undo strip after the last tile removed — fixed in `client.js`.**
  Measured: after removing the only paste tile the dock stayed mounted
  (`height 26px`, lone ↺ button, zero tiles) for the life of the session,
  because undo entries never expired. Fix: `pushUndo` arms a 30s timer that
  drops the entry and bumps the cards store; `ownerUndo` clears the timer when
  it pops the entry itself. Verified live: ↺ present inside the window and
  restoring the tile, dock unmounted (`tiles 0, dock false`) after expiry.
- **Fuse-strip recompute unresponsive after a live theme switch — recorded,
  unresolved (suspected host seat/renderer lifecycle).** With a bordered test
  surface forced, the dock fused on observer triggers on a fresh page, but
  after switching appearance dark→light (or light→dark) in the same session
  the same attribute triggers no longer recompute (`data-dcp-fused` stayed
  null over 2s of polls and repeated triggers, both documentElement and body
  mutations). The probe walk itself still finds the bordered ancestor, so the
  observer or the seat's React update path is what dies, not the probe. The
  base skin draws no bordered ancestor at all (0px across the whole chain),
  so it degrades to flush placement and the gate shots are unaffected;
  mount-time probe verified in light (`task9-fused-active-light.png`).
- **Supersedes the "fuse recompute dies after theme switch" bullet above:
  root cause was the test harness, not the host.** Forcing a bordered surface
  with a stylesheet rule tied on specificity (`[data-input-scroll]`, 0-1-0)
  with the host's `.QV5bUW_scroll` class rule makes the computed border
  read flip 0px/1px between ticks because the host re-inserts its styles
  into a ~164-`<style>` head; the synchronous in-callback probe then saw
  stale/zeroed values. Fix `63d55b7` defers every recompute to
  `requestAnimationFrame` (burst-collapsed) so the probe reads settled
  style. Verified on the clean profile with deterministic forcing (inline
  border on the scroll node): fuse on, guard off, both appearances, round
  trips cleanly; gate shots `task9-clean-{base,fused}-{light,dark}.png`.
  A stylesheet forcing rule must outrank the host (e.g. `html`-prefixed) and
  be removed entirely to guard — clearing only the inline style leaves it
  applied.
- **Task 9 gate provenance (per lead correction).** Gate geometry and shots
  were produced on the clean profile (`127.0.0.1:3080`, zero extra plugins);
  the earlier user-profile pass (`19997`, better-sidebar etc. loaded) stands
  as a stricter stress test. Regression delta on the user profile after the
  final commits: none — one synthetic tile measured 78×78, rail×input/send/
  scroll intersections 0 px², document scrollWidth == clientWidth, dock
  unmounted after undo expiry, light appearance. Console noise on both
  profiles is host-only (below).
- **Pre-existing host console noise, unrelated to the plugin:**
  `[deepseek-account] account read failed {field: profile}` and the
  notification-read failure appear on every load.

## 1p — Image routing (Task 3, 2026-12-09)

- **`file-for-non-vision` cannot detect vision capability — limitation
  recorded, fallback staged.** DSH documents no API (slot props, services or
  client hooks) that reports whether the session's model sees images; the
  previous best-effort probe (`[data-model-id]` / `[data-model-name]` DOM
  attributes matched against a name regex) was invented, matched nothing on
  the installed build, and would misfire on any model whose id happens to
  contain `vl`/`omni`. Removed. `file-for-non-vision` now stages exactly like
  `file-always` (normalise to PNG, `img-<timestamp>.png` into `saveDir`, dcp
  tile); the settings hint in `locale` en+zh says so.
- **`native` hands the file to DSH's own pipeline.** A pasted image in native
  mode is not staged and renders no dcp tile: the paste guard calls the seat
  owner prop `onAddFiles(files, dirs)` — the documented entry of the
  `conversation.input.attachments` registration — published by the mounted
  rail (`owner.addFiles`, keyed by session id, `'` fallback for the hero
  composer) so the host renders its native tile/preview and lightbox. This
  also fixes a mixed-paste loss: an over-threshold text plus an image in
  native mode used to `preventDefault()` and drop the image item on the floor.
- **Drop path unchanged.** The document-level drop listener already routes
  every drop (images included) through `onAddFiles` in all three modes, which
  is the host pipeline; Task 3 only aligned paste with it.
- **Clipboard image detection reads `dataTransfer.items`, not only `types`
  (commit 9647e7b).** Measured 2026-12-09 on a real Ctrl+V png paste on the
  clean profile: `clipboardData.types` is `["Files"]` — Chrome reports
  file-only clipboard content under the literal type `Files` — and the MIME
  lives on `items[0]` alone (`{ kind: "file", type: "image/png" }`). The
  types-only `hasImage` check therefore returned false for every image paste:
  in the file modes the guard bailed and the host's own paste path added a
  failing upload tile instead of the staged file. Detection now ORs both
  channels. Gate re-verified per mode on http://127.0.0.1:3080:
  `file-always` and `file-for-non-vision` stage `img-<timestamp>.png` plus a
  dcp tile and a mention with no host tile; `native` stages nothing and hands
  the file to `onAddFiles` (phase probe: propagation stops at document
  capture, the target phase never fires, so the host tile comes from the
  handoff, not the host paste path); a >threshold text paste still produces a
  dcp tile. Gate screenshots: `docs/screenshots/audit-task3-*.png`.

## 1q — Right-sidebar panel (Task 4, 2026-12-09): host-territory findings
- **The native right panel is the live face on BOTH profiles.** Probed on
  19997 (user profile) and 3080 (clean profile): `ctx.sidebarRightTabs.register`
  and `ctx.sidebarRight.openTab` exist and the panel column mounts
  (`[data-sidebar-right-panel]`), while the `betterSidebar` service is absent
  everywhere — the better-sidebar face is dead code on this install but kept
  per the spec's fallback chain (native → better → slide-over).
- **`definition.title` MUST be a function.** The host's `openTab` invokes
  `definition.title(address)` when creating the tab; a string title throws
  `definition.title is not a function` inside the host and the open silently
  falls through to our slide-over (caught live on 19997 before the fix:
  console warn + overlay viewer instead of the panel tab). Fixed in
  `bbd78a2`.
- **The host styles the tab chip, not us.** The chip in the panel header is
  host markup (measured 17.45 contrast in dark); only the body/title seats
  (`sidebar.right.pane.tab`, `sidebar.right.pane.tab.title`) are ours, so the
  panel body must inline theme tokens itself — which is why the appearance
  flip needed `watchTheme` in `DcpPanelBody` (`6a0215e`).
- **Stale host lacks the `/read` route.** `readBack` GETs
  `/dsh-clean-paste/read?session=…&name=…` and 404s on the running host
  (index.js predates the route; needs a DSH restart). Paste tiles are
  unaffected because `openPanel` seeds `params.text` from the in-memory
  paste; read-only file previews and post-reload reopening depend on the
  route. Host territory — recorded, not worked around.
- **HMR reapply leaks registrations without a reload.** Re-evaluating the
  client module without the previous teardown leaves the old tab type and
  locale namespace in the host registry; a fresh register then throws
  `already registered` and the stale definition (string title) stays live.
  Fixed client-side in `03b3bc8` (disposer bag on `globalThis`, disposed
  before re-register); a production load registers once and never hits it.
- **Host attachment uploads 404 in the sandbox profile.** The paperclip/drop
  path to the host attachment store fails there (failed-upload wrapper
  tile), so gate rows for host attachments were verified by measurement on
  19997 instead. Host territory.

### 1p — panel seats cannot carry params (2026-12-13)
`openResource(address, { params })` on the native right bar and `openTab(kind, …)` on better-sidebar both create the tab, but the pane body's `useTabInfo()` resolves with an EMPTY navigation on first mount (verified: same factory instance via an INST tag, `openPanel` logged, body stamped `openName: null, nav: null`). The pane body therefore renders as an empty paste sheet. Fix shipped: `openPanel` now opens every non-image tile in the right-docked overlay viewer (read-only for host attachments, editable for pasted text) instead of the native/better faces; the face registrations stay for a future host that passes params.

## 2 — Findings from the 0.2.0 rework (2026-12-24)

Read from the published sources of `@deepseek-ai/*` 0.2.2-rc.5. The npm packages
include `src/` and `docs/`, so there is no need to scan `app.asar`.

- **Message content is a list of blocks**, never a string. The 0.1 hook looked for
  string fields, so it never added the note. (Its regex and path check would each
  have stopped it as well.)
- **`read` returns up to 2000 lines / 50 KB**, and DSH's own prompt tells the
  model to read `@` paths. Without paging a staged paste comes back in full.
- **Tool arguments cannot be rewritten** (`tools/pre-execute` only allows, denies
  or asks); results can be replaced in `tools/post-execute`.
- **ClipboardEvent has no modifier keys.** Ctrl+Shift+V needs the keydown.
- **A mention needs a space after it.** Otherwise the file popup stays open and
  Enter picks from it instead of sending.
- **`session/disposed` is not a delete** (corrects 1i). Sessions are only ever
  archived: `workspace/session-archived`.
- **Raw `webServer` routes are unauthenticated.** Use `connection.requestRejection`.
- **Section 1p (panel seats cannot carry params) did not reproduce** on a clean
  profile: every tile now has its own address and opens with its own content.

## 3 — Findings from the 0.3.0 UI rework (2026-12-24)

- **DSH's own bar can be reused**: `ctx.slots.entries('conversation.input.attachments')`
  returns the registered entries with `component` and `inject` (corrects 1n, which
  redrew the row).
- **Vision capability is available** (corrects 1p): `inputModalities` from
  `llm.resolveModelInfo(provider, model)`.
- **Files attached through DSH** reach the model as "read that path"
  (`DSH_HOME/attachments/v1/files/<2>/<sha256>/<name>`), so they need paging too.
- **Claude Style** restyles DSH's component by its class names and redefines `--dsw-*`.
  Reusing both is the whole integration.
- **better-sidebar 0.36** hosts DSH's native sidebar tabs; no separate registration.

## 4 — 0.4.0 (2026-12-24)

- **Replacing old tool results** is a supported session operation; see
  `dsh-compaction-tool-result-pruner/src/index.ts`. The price event must come directly
  before the replacement.
- `engines.dsh` is checked with `includePrerelease`, so `<0.5.0-0` admits 0.4 alphas.
- Claude Style marks DSH's nodes with `data-dsh-claude-part`; those are steadier hooks
  than the hashed class names.
