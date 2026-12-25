# Changelog

## Unreleased

## 0.5.0 — 2026-12-25

- Clean Paste speaks every language DeepSeek Harness offers: English, Chinese, Japanese, Spanish, French, German, Russian and Brazilian Portuguese. Its settings, its page under Plugins and the README are translated too.
- The plugin is listed as "Clean Paste" under Plugins, no longer as `dsh-clean-paste`.
- With [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) installed, one of your mascots files a really large paste away and says how much it saved. They also get a paper hat, a paper clip and a fortune cookie from this plugin. Needs a version of Pixel Mascots newer than 1.2.1, and changes nothing without it.

## 0.4.3 — 2026-12-24

- The README pictures now show a real model, Qwen4-35B-A3B, answering with and without the plugin.
- "Undo remove" no longer writes over a file you pasted in the meantime.
- After "Undo remove", Enter sends the message again instead of picking a file from the
  mention popup. The number of tokens saved and "Insert as text" come back as well.
- Ctrl+Z after deleting a mention brings its card and file back with it.
- "Insert as text" keeps the space between the pasted text and the words after it.
- Removing a paste no longer leaves an empty line in the message.
- A file whose name starts like another one (`a.log` and `a.log.txt`) keeps its own card.
- An image saved as a file for a model without vision: the note now also points the model
  to an image reading tool, if a plugin such as modlens gives it one.

## 0.4.2 — 2026-12-24

- A new README that shows what the plugin does, with pictures from before and after.

## 0.4.1 — 2026-12-24

- Under dsh-claude-style, images are as high as the file cards (64px instead of 140px)
  and the empty space around file cards is gone.
- Images added with the + button or dropped in: if the model cannot view images, a
  "Save as file" link appears, because DSH would refuse to send them.
- Fixed the cursor landing inside a mention after two inserts in a row.

## 0.4.0 — 2026-12-24

First npm release.

- Shortens what the model read from pasted and attached files two messages ago
  ("Shorten old reads", on by default).

## 0.3.0 — 2026-12-24

- Pastes appear in DSH's own attachment bar; works with dsh-claude-style and
  dsh-better-sidebar.
- Automatic image mode: attach or save as a file, depending on the model.
- Large files attached through DSH get the same note and paged reads.
- Notes summarise logs by repeated and unusual lines.

## 0.2.0 — 2026-12-24

- The note describing a paste reaches the model; reads of pasted files are paged.
- Fixed Ctrl/Cmd+Shift+V, tiles that stayed after sending, broken non-ASCII text,
  and a cleanup that deleted other sessions' files.
- The plugin's web routes require DSH's sign-in.
