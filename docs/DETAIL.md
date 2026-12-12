# dsh-clean-paste — architecture detail

Companion to `README.md` (user-facing) and `NOTES.md` (investigation log).
This document describes how the plugin is wired, so a maintainer can change one
layer without breaking the others.

## Layers

| Layer | File | Responsibility |
| --- | --- | --- |
| Host entry | `index.js` | Config schema, web routes (the client↔host bridge), `agent/pre-step` note hook, session cleanup |
| Client entry | `client.js` | Paste interception, rail tiles, undo/clear/convert invariants, panel viewer, settings card, scoped CSS |
| Locale | `locale/en.json`, `locale/zh.json` | User-visible strings (see "Locale" below) |
| Patch | `cordis.patch.yml` | Inserts the plugin row (`id: dsh-clean-paste`, `config: {}`) |

## Seats and ownership

The composer's draft attachments are owned by **one** component: the rail.

- Seat `conversation.input.attachments` (declared `{ kind: 'single', scope: 'session-maybe' }` by the host conversation package) is taken at **priority -1**, so the host's own `ComposerAttachments` row keeps rendering at the default priority and our row shadows it only when the host renders nothing; the slot registry throws on a second registration at an occupied priority, hence -1.
- Fallback seat `conversation.input.dock` (order 10) renders the same tiles when the attachments seat is not live (`seatLive` gate in `DcpDock`); it is what shows tiles on the hero/empty composer, where the attachments seat is not mounted.
- Both seats render the same component set, so remove/undo/clear/convert behave identically wherever the tiles appear.

Tile kinds and shapes:

- `image` → square tile (78×78) with the preview surface; opens in place (host lightbox) — never routed to the panel.
- `paste` (staged text) and host `file` attachments → row chip (`.dcp-tile-doc`, 34px): type badge + name; stats live in the panel.

## Draft invariants (the ten-bug fixes)

1. **Single owner.** Tiles are derived from one draft store per session; the composer text never carries an `@` block for a staged file. Removing a tile deletes tile + staged file together; `ctrl+z` restores both; clearing the input empties tiles and staged files together.
2. **Convert to inline** replaces the tile with its text at the caret in one atomic step (no mention bookkeeping left behind).
3. **Undo strip** is per-removal and expires after 30s so a stale strip can never outlive the mistake.
4. **In-flight saves** are tracked (`inFlight` map keyed by filename); remove awaits the save before deleting, so a file can never reappear.

## Image routing (`imageMode`)

- `native` — the pasted image file is handed to DSH through the seat's `addFiles` (the host upload pipeline); it becomes a host attachment tile with preview and in-place opening.
- `file-always` — staged as `img-<timestamp>.png` under `saveDir`; tile opens in the panel (read-only image preview).
- `file-for-non-vision` — staged only when the bound model lacks vision support (host model capability probe), else `native`.

## Panel viewer

- Documents open read-only in the **right sidebar panel**: `ctx.sidebarRightTabs.register` when present (native face on both profiles of this install), `ctx.betterSidebar.registerTab` when better-sidebar is installed, otherwise a right-docked slide-over in `shell.overlay`.
- Pasted text is the only editable surface: monospaced editor, line numbers, debounced autosave to the staged file, filename rename, stats, convert-to-inline, copy mention.
- If the staged file was edited or removed since the message was sent, history cards open the same panel read-only.

## Theming

All colours come from DSH tokens read at runtime (`cv()` over `--dsw-alias-*` /
`--dsh-claude-*`, with per-appearance fallbacks) and published as `--dcp-*`
custom properties on the dock; tile tint and outline are `color-mix()` over the
theme label token so they separate from the composer surface in light, dark and
claude style without hardcoded hex. The fused rail strip (`--dcp-fuse-*`,
`data-dcp-fused`) probes the composer surface geometry at runtime and degrades
to unfused placement when the probe finds nothing.

## Host bridge

`fs` is not `@Remote`, so the client reaches the filesystem through host
`webServer` routes registered by `index.js`: `save`, `save-image`, `read`,
`rename`, `delete`, `config`, `probe`. Workspace resolution order: session
committed cwd → workspace reported by the client (absolute, existing) → service
default. Staged files always travel to the model as a path reference
(`@<saveDir>/<name>` plus a lines/size/first-lines note appended by the
`agent/pre-step` hook); the payload is never inlined.

## Locale

`client.js` embeds the dictionaries (`TILE_COPY`, `SETTINGS_COPY`, flat short
keys, `en` + `zh`) and registers them with the client locale service; the
browser bundle cannot fetch package JSON at boot, so the embedded objects are
the runtime source. `locale/en.json` and `locale/zh.json` are GENERATED
MIRRORS of those dictionaries — run `node sync-locale.mjs` after editing the
dictionaries; the script also fails on key clashes between the two copies.