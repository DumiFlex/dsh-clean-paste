# dsh-clean-paste — architecture detail

Companion to `README.md` (user-facing) and `NOTES.md` (investigation log).
This document describes how the plugin is wired, so a maintainer can change one
layer without breaking the others.

## Layers

| Layer | File | Responsibility |
| --- | --- | --- |
| Host entry | `index.js` | Config schema, web routes (the client↔host bridge), `agent/pre-step` note, `tools/post-execute` read paging, session cleanup |
| Context | `context.js` | Note text, mention parsing, read paging (pure) |
| Client entry | `client.js` | Paste guard, attachment bar, sidebar panel, draft rules, settings card |
| Locale | `locale/<language>.json` | User-visible strings (see "Locale" below) |
| Patch | `cordis.patch.yml` | Inserts the plugin row (`id: dsh-clean-paste`, `config: {}`) |

## The attachment bar

`conversation.input.attachments` is a `single` slot: one component draws the row.
`DcpBar` registers at priority -1, finds DSH's own component with
`ctx.slots.entries(slot)`, and renders it with a longer `attachments` list: the
user's attachments plus one `{ kind: 'file' }` entry per staged paste (id prefix
`dcp:`). `onRemoveAttachment` routes our ids to `ownerRemove`, all others to DSH.

DSH's file card has no open action, so `DcpBar` marks our cards (found by their
`title`, last match wins) with `data-dcp-open`. If DSH's component is ever missing,
a plain list is drawn instead.

0.1 redrew the whole row itself, which broke under Claude Style and would have
missed every DSH change. Do not go back to that.

## Draft rules

1. A card exists only while its `@` mention is in the draft.
2. × removes card, mention and file, with undo for 30 seconds. Deleting the mention
   by hand does the same.
3. An EMPTY draft means sent or cleared, which look alike: the card goes at once, the
   file stays, and the card returns if the mention does (`dcp:retired:<session>`).
4. Saves in flight are awaited before a delete.

## Images

`GET /vision?session=` resolves the session's model (`agents.get(id).model.current()`,
else the default model) and reads `llm.resolveModelInfo().inputModalities`, the field
DSH itself checks before it accepts an image prompt. `null` = not declared.

## Sidebar

One tab type in DSH's right sidebar (`sidebarRightTabs`), one address per file.
better-sidebar shows the same tabs, so it needs no code of its own. The tab reads
session and file name from the address, which survives a reload.

## Styling

Only `--dsw-*` variables, no theme detection. Two rules target Claude Style: it draws
its box around the cards only, so the status line needs different margins; and it shows
images at 140px and keeps the row that high, which is set back to 64px, the height of a
file card.

## Host bridge

`fs` is not `@Remote`, so the client reaches files through `webServer` routes in
`index.js`: `config`, `save`, `save-image`, `read`, `rename`, `delete`, `vision`. Raw routes
have no authentication, so each one calls `connection.requestRejection(req)`,
the same check DSH applies to `/api`. Workspace order: session cwd → workspace
reported by the client → service default.

## Context saving

- `agent/pre-step` appends ONE extra user message (`source.kind:
  'dsh-clean-paste'`, `form: 'notice'`) describing the mentioned files. The
  user's message is never modified. `content` is always a list of blocks.
- `tools/post-execute` returns `{ kind: 'accept', value }` with fewer `lines` for
  a `read` of a staged file; DSH re-renders it with its own "Use offset=N" footer.
  Nested calls (`exec.parent`) stay whole: they feed a script, not the context.
- `releaseOldReads` runs before `next()` on a user message. It replaces `read` results
  older than the previous turn with the protocol of DSH's `tool-result-pruner`: a
  `compaction/prune` event, then a `tool/result` with `surfaceOp: replace`. The log keeps
  the original. It waits for 1,500 tokens, because a local server re-processes the prompt
  from the changed point.
- `.owners.json` in the save folder maps file → session. Cleanup uses
  `workspace/session-archived`. Never use `session/disposed`: it also fires when
  DSH unloads a session or exits.

## Locale

`client.js` embeds the dictionaries (`TILE_COPY`, `SETTINGS_COPY`, flat short
keys) in DSH's eight languages (`en zh ja es fr de ru pt`) and registers them
with the client locale service; the browser bundle cannot fetch package JSON at
boot, so the embedded objects are the runtime source. `locale/<language>.json`
are GENERATED: those dictionaries plus `meta`, the name, description and page
(`docs/<language>/README.md`) DSH shows under Plugins, which come from
`PAGE_COPY` in `sync-locale.mjs`. Run `npm run locale` after editing either; the
script also fails on key clashes between the two copies, and the tests fail when
a language misses a text.
