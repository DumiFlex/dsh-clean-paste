# dsh-clean-paste — verification

Version 0.4.0, checked 2026-12-24 on Linux with Chrome and a mock model that records
each request. The packed npm tarball was installed into new profiles of:
DSH 0.2.2-rc.5; DSH 0.3.0-rc.4; DSH 0.3.0-rc.4 with dsh-claude-style 0.23.5 and
dsh-better-sidebar 0.36.0; DSH 0.4.0-alpha.1. The spacing and cursor fixes and the
"Save as file" link came last and were checked on the first three.

## On all four

- 26 steps in the real UI (28 on the first three): short paste stays text; big paste becomes card, mention and
  identical file; one Enter sends; card leaves and file stays; note present; read paged;
  `grep` finds a line in the ignored folder; Ctrl+Shift+V; two rapid pastes; remove and
  undo; reload with a draft; clear and Ctrl+Z; panel shows, renames, saves; insert as
  text; hand-deleted mention; unauthenticated request refused; session reload.
- Six messages, a 900-line log in each of the first four; the model reads each once. Size
  of each request on 0.3.0-rc.4, in characters without the system prompt:

  | Shorten old reads | 1 | 2 | 3 | 4 | 5 | 6 |
  | --- | --- | --- | --- | --- | --- | --- |
  | off | 13,253 | 22,484 | 31,723 | 40,962 | 41,076 | 41,190 |
  | on | 13,253 | 22,492 | 23,902 | 25,312 | 17,597 | 9,882 |

  The chat reloads and continues afterwards.

## On some

- 0.3.0-rc.4 (version 0.3.0 of the plugin): image with a text-only and with a vision
  model, large file attached through DSH, panel after a reload, 620 px wide window,
  saving settings, light and dark.
- 0.3.0-rc.4 with both plugins and DSH's side chat: a paste lands only in the message box
  it was made in.

- 0.3.0-rc.4, plain and with both plugins: images next to pastes and attached files. With a
  vision model: two images, preview, removing them, sending. With a text-only model: a pasted
  image becomes a file; one added with + is offered "Save as file" and then sends.

## Not checked

The Windows desktop app; a real local model; a real publish to npm (only a dry run).

## Repeat

`npm test` runs the 18 host tests.
