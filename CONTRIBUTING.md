# Working on Clean Paste

| Branch | What it is |
| --- | --- |
| `dev` | Where work goes, by pull request |
| `main` | What is out: a new version in it is published by itself |

Nobody pushes to either of them, and neither is ever deleted.

## A change

1. Branch off `dev`: `feat/…`, `fix/…`, `docs/…`, `refactor/…`, `test/…` or `chore/…`.
2. If you changed a text in `client.js`, run `npm run locale` and commit `locale/` too.
3. If people who use the plugin will notice the change, say so in their words under `## Unreleased` at the top of [CHANGELOG.md](CHANGELOG.md).
4. `npm run lint && npm test`, then a pull request into `dev`. Its title is a [Conventional Commit](https://www.conventionalcommits.org) (`feat: …`, `fix: …`), because it becomes the commit.
5. When `check` and `pr-title` are green, squash-merge it.

Leave the version in `package.json` alone, the release raises it.

To try your copy in DeepSeek Harness: `dsh plugin --profile web add <this folder>`, then restart DSH.

## A release

[docs/RELEASING.md](docs/RELEASING.md) describes branches, versions, notes and releases. It is the same in all DumiFlex repositories. In short: when the maintainer says so, `dev` goes into `main` with a merge commit, and [publish.yml](.github/workflows/publish.yml) does the rest up to npm, where a maintainer approves the version.

Before that, try the plugin from `dev` in a real DeepSeek Harness ([docs/VERIFICATION.md](docs/VERIFICATION.md) lists what to check).

`publish.yml` must keep its file name: npm accepts packages from that file only.

## Where things are

| File | What it does |
| --- | --- |
| `index.js` | Host side: settings, web routes, the hooks that add the note and page the reads |
| `context.js` | The note for the model and the read paging, as pure functions |
| `client.js` | Browser side: attachment bar, sidebar, settings page |
| `locale/` | Written from the texts in `client.js` by `sync-locale.mjs` |
| `test/` | Host tests |

[docs/DETAIL.md](docs/DETAIL.md) explains how the parts work together. [NOTES.md](NOTES.md) keeps what was learned about DeepSeek Harness while building this.
