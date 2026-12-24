# Working on Clean Paste

| Branch | What it is |
| --- | --- |
| `dev` | Where work goes, by pull request |
| `main` | What is out: a new version in it is published by itself |

Nobody pushes to either of them, and neither is ever deleted.

## A change

1. Branch off `dev`: `feat/…`, `fix/…`, `docs/…`, `refactor/…`, `test/…` or `chore/…`.
2. If you changed a text in `client.js`, run `npm run locale` and commit `locale/` too.
3. If people who use the plugin will notice the change, say so in their words under `## Next` at the top of [CHANGELOG.md](CHANGELOG.md). Add that heading if it isn't there.
4. `npm run lint && npm test`, then a pull request into `dev`. Its title is a [Conventional Commit](https://www.conventionalcommits.org) (`feat: …`, `fix: …`), because it becomes the commit.
5. When `check` and `pr-title` are green, squash-merge it.

Leave the version in `package.json` alone, the release raises it.

To try your copy in DeepSeek Harness: `dsh plugin --profile web add <this folder>`, then restart DSH.

## A release

The version in `main` decides: when it has no tag yet, [publish.yml](.github/workflows/publish.yml) publishes it.

1. Try the plugin from `dev` in a real DeepSeek Harness ([docs/VERIFICATION.md](docs/VERIFICATION.md) lists what to check).
2. On a branch `chore/release` off `dev`, run `npm run release`. It picks the next version from the commits and gives `## Next` in the changelog its number. `npm run release -- 0.5.0` takes a version of your own.
3. Pull request into `dev`, titled `chore: release X.Y.Z`.
4. Pull request from `dev` into `main`, merged with a merge commit (not squashed).
5. GitHub tests it, stages it on npm, and makes the tag and the GitHub release with the changelog part.
6. A maintainer approves it on npmjs.com, under Staged Packages. Only then do people get it.

Merging `dev` into `main` without step 2 publishes nothing. That is how a change to the README gets onto GitHub alone.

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
