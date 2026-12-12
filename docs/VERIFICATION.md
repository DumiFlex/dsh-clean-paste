# dsh-clean-paste — verification checklist

Evidence key: `docs/screenshots/*` are gate captures on the clean profile
(`127.0.0.1:3080`) unless the name says `19997` (user profile); live probes were
run against both profiles with Playwright and are cited by measurement.
Last full pass: 2026-12-12 (round 3; oversize notice verified live on the
desktop profile after the per-request config fix, build 8).

## The ten reported bugs

| # | Report | Fixed by | Evidence | Status |
| --- | --- | --- | --- | --- |
| 1 | Themes unreadable (light/dark/claude) | tokens read at runtime with per-appearance fallbacks; badge tints via `color-mix` | `audit-settings-light/dark.png`, `audit-ten-tiles-light/dark.png`, `audit-doc-panel-light/dark.png`, `claude-dark-settings.png` | PASS |
| 2 | Card mispositioned / behind claude-style overview | tiles live inside the composer's own attachment rail seat (`conversation.input.attachments`, priority -1) + `conversation.input.dock` fallback; fused strip probes the surface | `audit-empty-light/dark.png`, `claude-dark-one.png`, live `dcp-tiles-doc.png` (tiles inside `.QV5bUW_card`) | PASS |
| 3 | Remove didn't remove the @-block | no @-block exists; tile is the only reference | single-owner draft store; gate run (remove → tile + staged file gone) | PASS |
| 4 | Remove didn't delete the file / undo desync | one owner: remove = tile + file; `ctrl+z` restores both; undo strip expires after 30s | gate run; NOTES §1n decisions | PASS |
| 5 | Clear input didn't clear files | clear wired to the same owner | `audit-empty-light/dark.png` after clear | PASS |
| 6 | Convert-to-inline crashed / wrong place | atomic tile→text replacement at the caret | gate run (pencil → text at caret, no tile left) | PASS |
| 7 | Viewer not in the sidebar | right-sidebar panel via `sidebarRightTabs` (native) / better-sidebar tab / slide-over fallback | `audit-doc-panel-19997-light.png`, `audit-doc-panel-dark.png`, `audit-task4-3080-paste-panel.png` | PASS |
| 8 | Overflow / off-design tiles | rail scrolls with edge arrows; doc tiles are 34px row chips like the host's own chips | `audit-ten-tiles-scrolled-light/dark.png`, live `dcp-tiles-doc.png` | PASS |
| 9 | Settings unreadable / wrong controls | DSH primitives on the Plugins page (switches, segmented, fields, browse) | `audit-settings-light/dark.png`; live 19997 Plugins page | PASS |
| 10 | Ghost border line above composer | not ours: both rows unmount when empty; host-side stuck failed upload (NOTES §1q) | row-return-null code paths + live empty-composer captures | DOCUMENTED |

## Core behaviours

| Behaviour | Evidence | Status |
| --- | --- | --- |
| Long paste (> charThreshold or lineThreshold) becomes a tile + `@` reference line, file staged under `saveDir` | live: tile meta "40 lines · 1.7 K", mention line `@.dsh/pastes/paste-…txt`, file on disk | PASS |
| Short paste stays inline | threshold gate in the paste handler | PASS |
| `Ctrl/Cmd+Shift+V` bypasses (plain inline) | guard checks the modifier first | PASS |
| Duplicate filename resolves with `-2`, `-3`, … | `resolveName` collision loop; live earlier captures | PASS |
| Remove before send deletes the staged file | in-flight save awaited, then delete | PASS |
| Staged file appears in mention autocomplete | staged inside the workspace at save time | PASS |
| Sent message carries the path + lines/size/first-lines note, never the payload | `agent/pre-step` hook, idempotent | PASS |
| Mention resolves to the path exactly once (no double conversion) | host mention resolver contract (Phase 1c) | PASS |
| Image paste follows `imageMode` (native / file-always / file-for-non-vision) | `audit-task3-native-light.png`, `audit-task3-file-always-light.png`, `audit-task3-file-non-vision-light.png` | PASS |
| Works with `dsh-claude-style` absent | clean profile gates (3080) | PASS |
| Works with no workspace set | client reports its workspace; host falls back to session cwd → default | PASS |
| Works over plain `http://` LAN | routes are origin-relative `webServer` registrations; verified on 19997/3080 | PASS |
| Locale key parity (`locale/en.json` ≡ `locale/zh.json` ≡ embedded dictionaries) | `node sync-locale.mjs` regenerates both files from the embedded `TILE_COPY`/`SETTINGS_COPY` (61 keys each, clash check built in) | PASS |
| Paste over `maxPasteBytes` falls back inline WITH a one-line notice | live 2026-12-12 (build 8): setting at 100, 2670-char paste → text inline in the draft, `.dcp-notice` "Paste over the size limit — kept inline.", 0 tiles; setting restored to 5242880 (`dcp-notice.png`) | PASS |
| Settings changes reach the routes live (no restart needed for config) | live: `maxPasteBytes` 100 → 5242880 saved on the Plugins page and read by `/save` + `/config` without an app restart (`be3925d`) | PASS |

## How to re-run the live probes

1. Start DSH (`dsh web` prints the token URL; the desktop app prints its own).
2. Open a session, paste >30 lines into the composer, attach a PDF and a PNG.
3. Expect: image tile (square, preview), PDF/TXT row chips, one `@` line per
   staged file, no full text in the draft.
4. Remove a tile → tile and staged file disappear together; `ctrl+z` restores.
5. Open the right panel on a TXT tile (editable) and on a PDF tile (read-only).
6. Toggle the appearance (light/dark/claude) → tiles keep ≥4.5:1 label contrast.