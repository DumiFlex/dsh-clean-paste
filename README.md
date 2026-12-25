<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**Paste a huge log into DeepSeek Harness without filling up the model's memory.**

**English** · [中文](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/zh/README.md) · [日本語](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ja/README.md) · [Español](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/es/README.md) · [Français](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/fr/README.md) · [Deutsch](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/de/README.md) · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · [Português](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/pt/README.md)

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

A model can only keep a limited amount of text in mind, its *context window*. When you paste a 900-line log, all of it goes in there and is sent again with every message that follows. A local model with a small window gets slow, forgets the start of the chat, or runs out of space.

Clean Paste is a plugin for [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) (DSH). It saves a big paste as a file in your workspace and tells the model what is in it. The model then looks up only the lines it needs.

## Before and after

The same question about the same 900-line log, answered by Qwen4-35B-A3B on a home PC.

| Without Clean Paste | With Clean Paste |
| --- | --- |
| ![The message box is full of log lines and the question has scrolled out of view](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![The log is one file card above the question, with a line saying that about 21K tokens were saved](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| The log floods the message box and your question is gone from view. | The log is a card, and you can still read your question. |
| ![After the answer, 63% of the context window is used](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![After finding the same cause, 22% of the context window is used](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| One question in, **63%** of the context window is used (bottom right). | The same cause found, with **22%** used. |

Most of those 22% are DSH's own instructions and tools, which are there in every chat.

<details>
<summary>How this was measured</summary>

DSH 0.3.0-rc.4 with a 131,072-token window, once without Clean Paste and once with version 0.4.2. Both sides ran once, with Qwen4-35B-A3B (NVFP4) on a local Basalt 0.8.0 server, and the token counts come from that server. With the plugin the model searched the log and read about 60 lines around the error.

| Tokens sent to the model | Without | With |
| --- | --- | --- |
| First request | 79,900 | 23,600 |
| First answer, all three requests together | 243,100 | 76,300 |
| Request for the fourth question | 82,700 | 25,500 |

The first answer took 43 seconds without the plugin and 23 with it. That is a rough guide: it was one run, and the model took different steps on each side.

The "~21K tokens saved" in the picture is an estimate at 4 characters per token. Qwen needs more for a log full of numbers, about 56,000 tokens for this one.

</details>

## Install

In DSH, open **Plugins → Add plugin** and enter `dsh-clean-paste`. Or in a terminal:

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

Restart DSH afterwards. You need DSH 0.2.2-rc.5 or newer.

Then paste as usual. Text over 1,500 characters or 30 lines becomes a card, anything shorter stays text.

## When it helps

- **Logs and stack traces.** The model gets the line numbers of the errors and the lines that stand out, so it knows where to look.
- **Long files and documents** you only have a question about.
- **Local models** with a small context window, or a slow computer that has to read every token.
- **Long chats**, because the paste isn't sent again with each message.

It saves nothing when the model needs the whole text, for example to translate it. Paste with <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> then, which always pastes plain text.

## What the model sees

Your message carries a short mention, `@.dsh/pastes/PoolTimeoutError.log`. Next to it the model gets a description of the file. This is the one from the pictures, shortened:

```
.dsh/pastes/PoolTimeoutError.log — 900 lines, 82.8 KB, ~21208 tokens
Error lines:
640: 2026-12-24 08:23:36.389 ERROR [checkout] order 58213 failed: PoolTimeoutError: …
Repeated lines (3 shapes, numbers as #):
321× #-#-# #:#:# INFO  [http] GET /api/cart # #ms request=# ip=#
Unusual lines (first 5 of 7):
598: 2026-12-24 08:22:52.653 INFO  [jobs] export-orders started, opening one connection per customer
612: 2026-12-24 08:23:07.773 WARN  [pool] waiting for a free connection, 20 of 20 in use
```

Two more things keep the text out:

- **Reading in small parts.** One read returns about 2,000 tokens, and the model can ask for more. Without this, a model that simply opens the file would load up to 50 KB at once.
- **Old reads are shortened.** Two messages later, what the model read from the file becomes a one-line pointer. You still see it in the chat, and the model can read it again.

Both also work for large text files you attach with DSH's + button or by dragging them in. Shell commands such as `cat` are not limited.

## Working with your pastes

![A pasted log opened in the sidebar, with buttons to insert it as text, copy the mention or remove it](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **Click a card** to open the paste in the sidebar. There you can edit it, rename it, copy its mention, put it back as text or remove it.
- **Changed your mind?** "Insert as text" above the cards puts the paste back into the message. After removing a card you have 30 seconds to undo it.
- **Passwords and keys.** You get a warning when a paste looks like it contains one.
- **After sending**, the card goes away and the file stays in `.dsh/pastes`, because your message points at it. The folder is added to `.gitignore`.
- **Images.** A pasted image is attached if the model can view images and saved as a file if it can't. With modlens installed, modlens takes pasted images for those models instead and puts the path of its own copy in the message.
- **Themes and languages.** Cards and colours are DSH's own, so skins such as `dsh-claude-style` apply to them. The plugin speaks all eight languages of DSH and follows its language setting. The sidebar also works inside `dsh-better-sidebar`.
- **Pixel Mascots.** With [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (newer than 1.2.1), one of them files pastes of 5,000 tokens or more away and says how much that saved. They also get a paper hat, a paper clip and a fortune cookie. You can switch that off in their settings, under Mascots.

## Settings

You find them under **Plugins → Clean Paste**.

![The settings page of the plugin](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

If your model has a very small window, lower **Tokens per read** first.

<details>
<summary>All settings</summary>

| Setting | Key | Default | What it does |
| --- | --- | --- | --- |
| Convert large pastes to files | `enableTextToFile` | on | Off keeps every paste as text |
| Character threshold | `charThreshold` | `1500` | A paste with more characters becomes a file |
| Line threshold | `lineThreshold` | `30` | A paste with more lines becomes a file |
| Smart file names | `smartAutoNaming` | on | Names the file after its first heading or detected language |
| Warn on secrets | `warnOnSecrets` | on | Warns when a paste looks like it holds a password, key or token |
| Pasted images | `imageMode` | Automatic (`file-for-non-vision`) | Automatic, always attach (`native`) or always save as a file (`file-always`) |
| Tokens per read | `readPageTokens` | `2000` | The most the model gets from one read, `0` for no limit |
| Limit reads of | `readPageScope` | Pasted and attached files (`staged`) | Or every file (`all`) |
| Shorten old reads | `releaseOldReads` | on | Replaces what was read two messages ago with a one-line pointer, once about 1,500 tokens can be freed |
| Save directory | `saveDir` | `.dsh/pastes` | Where the files go, inside the workspace |
| Maximum paste size (bytes) | `maxPasteBytes` | `5242880` | Larger pastes stay text, with a notice |
| Remove files when a session is archived | `cleanupOnSessionDelete` | off | Deletes only the files pasted in that session |
| Debug logging | `debug` | off | Extra lines in the browser console |

</details>

## Working on it

[CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md) covers branches, checks and releases, and [docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md) how the plugin is built. What is new in each version is in the [changelog](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md).

MIT licensed.
