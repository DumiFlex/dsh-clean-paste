# Changelog

## 0.4.0 — 2026-12-24

First npm release.

- Shortens what the model read from pasted and attached files two messages ago
  ("Shorten old reads", on by default).
- No more empty space around file cards under dsh-claude-style.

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
