# dsh-clean-paste — verification

Version 0.3.0, checked 2026-12-24 on Linux with Chrome and a mock model that records
each request. Setups: DSH 0.2.2-rc.5; DSH 0.3.0-rc.4; DSH 0.3.0-rc.4 with
dsh-claude-style 0.23.5 and dsh-better-sidebar 0.36.0.

## On all three setups

26 steps in the real UI: short paste stays text; big paste becomes card, mention and
identical file; one Enter sends; card leaves and file stays; note present; read paged;
`grep` finds a line in the ignored folder; Ctrl+Shift+V; two rapid pastes; remove and
undo; reload with a draft; clear and Ctrl+Z; panel shows, renames, saves; insert as
text; hand-deleted mention; unauthenticated request refused; session reload.

Also: panel after a reload, panel for a file that was sent, 620 px wide window, saving
settings, and a pasted image with a text-only model.

## On both 0.3.0-rc.4 setups

Light and dark by screenshot; image with a vision model reaches the model as an image;
a large file attached through DSH gets the note.

## Not checked

The Windows desktop app; a real local model; main and side chat open at the same time;
better-sidebar plug-ins other than the sidebar itself.

## Repeat

`npm test` runs the 17 host tests.
