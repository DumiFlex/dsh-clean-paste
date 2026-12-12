# dsh-clean-paste

Turns large clipboard pastes into workspace files and shows them as tiles in
DeepSeek Harness's own composer attachment rail. The staged file is the only
thing the model receives: the composer carries a `@<saveDir>/<name>` reference
plus a one-line note (lines, size, first lines) appended by the `agent/pre-step`
hook — the pasted payload is never inlined into the prompt.

## Behaviour

- **Paste interception** — one delegated capture-phase `paste` listener per
  composer (main and sidebar). A text paste becomes a tile only above
  `charThreshold` OR `lineThreshold`; Ctrl/Cmd+Shift+V pastes plain text inline
  and is never touched. Pastes into non-composer inputs are ignored.
- **Rail tiles** — DSH's `conversation.input.attachments` seat owns the row
  (our registration sits below the host's own row via a negative priority, so
  host attachments and staged files render in ONE row). Corner × removes, the
  pencil converts a pasted text tile back to inline text, undo and clear are
  wired to the same single owner, so nothing desynchronises.
- **Two shapes** — while no preview-bearing attachment (image) is in the rail
  every tile is a compact chip (26px row); the moment an image joins, the whole
  rail animates to square cards so previews have room. Geometry is measured,
  not assumed.
- **Images** — bmp/tiff/webp are normalised to PNG offscreen. `imageMode`
  decides: `native` keeps the image in the message (DSH's own path),
  `file-always` writes `img-<timestamp>.png` into the save folder,
  `file-for-non-vision` stages like `file-always` (DSH does not document model
  vision capability, so detection is not possible yet).
- **Viewer panel** — right-docked slide-over (the native panel /
  better-sidebar registry when one is installed): editable filename, line and
  byte stats, monospaced editor with line numbers and debounced save, image
  preview, convert-to-inline, copy-mention, close and remove. Pasted text is
  editable; documents open read-only.
- **Themes** — every colour is read from DSH's own tokens at runtime
  (`--dsw-alias-*`, `--dsh-claude-*`) with measured fallbacks; nothing is
  hardcoded, so base dark/light and `dsh-claude-style` all read correctly. All
  CSS is scoped under `.dcp-`.
- **Settings** — the Plugins page row card, built from DSH's own
  `dsh-client-ui-primitives` (switches, segmented control, numeric and text
  fields, workspace directory chooser).

## Settings (Plugins → Clean paste)

| Key | Default | Meaning |
| --- | --- | --- |
| `enableTextToFile` | `true` | convert large text pastes to files; off keeps everything inline |
| `charThreshold` | `1500` | characters above which a text paste becomes a file |
| `lineThreshold` | `30` | lines above which a text paste becomes a file |
| `smartAutoNaming` | `true` | name files from the first heading / detected language |
| `imageMode` | `native` | `native` \| `file-always` \| `file-for-non-vision` |
| `saveDir` | `.dsh/pastes` | workspace-relative staging folder (absolute allowed inside the workspace) |
| `warnOnSecrets` | `true` | badge pastes that look like they hold a key or token |
| `cleanupOnSessionDelete` | `false` | delete staged files when their session is removed |
| `maxPasteBytes` | `5242880` | larger pastes stay inline with a notice |
| `debug` | `false` | extra lines in the host log |

## Layout

```
dsh-clean-paste/
  index.js          host entry: Config schema + webServer routes
  client.js         browser module: rail, tiles, viewer, settings card
  cordis.patch.yml  bundle patch row
  package.json      dsh.bundle.patch + dsh.client (platform web)
  sync-locale.mjs   regenerates locale/*.json from the embedded dictionaries
  locale/           generated mirrors (en, zh) — run sync-locale.mjs
  docs/             DETAIL.md (architecture), VERIFICATION.md (checklist)
  NOTES.md          phase findings and host-API lessons
```

## Install

```
dsh plugin --profile web     add <path-to>/dsh-clean-paste
dsh plugin --profile desktop add <path-to>/dsh-clean-paste
```

Restart the app afterwards (host-entry changes need a full restart; client-only
changes reload with the page). Or from a session: `plugin_manager install_bundle
<path>` — same restart rule.

## Docs

- `docs/DETAIL.md` — architecture, seats, host bridge, locale.
- `docs/VERIFICATION.md` — the ten reported bugs and the live checklist.
- `NOTES.md` — what was found about the host while building (slots, services,
  asar quirks) so the next change does not re-derive it.