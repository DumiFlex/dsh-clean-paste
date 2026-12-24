# dsh-clean-paste

Keeps large pastes out of the model's context in DeepSeek Harness. A big paste is
saved as a file in your workspace and shown as a tile above the message box; the
message carries only a short `@.dsh/pastes/<name>` mention. Made for local models
with small context windows.

## How it saves context

1. **The paste is not in your message.** Only the mention is.
2. **The model gets a short description instead**: size, first lines, and line
   numbers of headings or errors. For logs it also gets the most common lines with
   counts and the unusual ones. With many files the descriptions get shorter.
3. **Reading is paged.** DSH's `read` tool normally returns up to 50 KB at once, so
   a model that just opens the file would load it all. Reads now return about
   `readPageTokens` tokens, and the model can ask for the next part.

4. **Old reads are shortened.** Two messages later, what the model read from these
   files becomes a one-line pointer. The chat still shows it, and the model can read
   it again. This happens only once about 1,500 tokens can be freed, because a local
   server has to process the prompt again from that point.

Points 2 to 4 also cover large text files you attach with DSH's own + button or by
drag and drop.

Measured with a 98 KB log and a test model that simply reads the file: the
follow-up request shrank from about 58,000 to 12,000 characters (system prompt not
counted).

It saves nothing when the task needs the whole text ("translate all of this").
Paste with Ctrl/Cmd+Shift+V in that case. Shell commands such as `cat` are not
paged.

## Behaviour

- **Pasting**: a text paste above `charThreshold` or `lineThreshold` becomes a
  card in DSH's attachment bar. Ctrl/Cmd+Shift+V always pastes text.
- **The line above the cards** shows the tokens saved, warns about possible
  passwords or keys, and offers "Insert as text" and "Undo remove" (30 seconds).
- **Click a card** to open it in the right sidebar: edit, rename, copy the mention,
  insert as text, or remove.
- **After sending** the card disappears and the file stays, because the sent message
  points at it. Deleting the mention from a draft removes card and file.
- **Images**: on Automatic, a pasted image is attached if the current model can view
  images and saved as a file if not. A model that does not declare this gets the
  image attached.
  Images added with + or dropped in are attached; if the model cannot view them, a
  "Save as file" link appears.
- **Looks**: cards, buttons and colours are DSH's own, so skins such as
  `dsh-claude-style` apply to them. The sidebar tab also works inside
  `dsh-better-sidebar`.

## Settings (Plugins → Clean paste)

| Key | Default | Meaning |
| --- | --- | --- |
| `enableTextToFile` | `true` | convert large text pastes to files; off keeps everything inline |
| `charThreshold` | `1500` | characters above which a text paste becomes a file |
| `lineThreshold` | `30` | lines above which a text paste becomes a file |
| `smartAutoNaming` | `true` | name files from the first heading / detected language |
| `imageMode` | `file-for-non-vision` | pasted images: `file-for-non-vision` = Automatic, `native` = always attach, `file-always` = always a file |
| `saveDir` | `.dsh/pastes` | workspace-relative staging folder (absolute allowed inside the workspace) |
| `warnOnSecrets` | `true` | badge pastes that look like they hold a key or token |
| `cleanupOnSessionDelete` | `false` | delete a session's own pasted files when it is archived |
| `readPageTokens` | `2000` | most tokens per read; lower it for small context windows, `0` = no limit |
| `readPageScope` | `staged` | limit reads of `staged` (pasted and attached files) or `all` files |
| `releaseOldReads` | `true` | two messages later, replace what the model read from these files with a one-line pointer |
| `maxPasteBytes` | `5242880` | larger pastes stay inline with a notice |
| `debug` | `false` | extra lines in the browser console |

## Layout

```
dsh-clean-paste/
  index.js          host entry: Config schema, web routes, agent and tool hooks
  context.js        the note for the model and the read paging (pure functions)
  client.js         browser module: attachment bar, sidebar panel, settings card
  cordis.patch.yml  bundle patch row
  package.json      dsh.bundle.patch + dsh.client (platform web)
  sync-locale.mjs   regenerates locale/*.json from the embedded dictionaries
  locale/           generated mirrors (en, zh) — run sync-locale.mjs
  test/             host tests: npm test
  docs/             DETAIL.md (architecture), VERIFICATION.md (checklist)
  NOTES.md          phase findings and host-API lessons
```

## Install

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

Or in DSH: Plugins → Add plugin → `dsh-clean-paste`. Restart DSH afterwards. Needs
DSH 0.2.2-rc.5 or newer. For a local checkout, use its folder instead of the name.

## Release a new version

```
npm version patch      # or minor / major; also creates the git tag
npm publish            # runs the tests first
```

## Docs

- `docs/DETAIL.md` — architecture, seats, host bridge, locale.
- `docs/VERIFICATION.md` — the ten reported bugs and the live checklist.
- `NOTES.md` — what was found about the host while building (slots, services,
  asar quirks) so the next change does not re-derive it.