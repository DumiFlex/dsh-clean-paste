# Changelog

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
