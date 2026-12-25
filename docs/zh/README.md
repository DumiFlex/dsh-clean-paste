<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**把超长日志粘贴进 DeepSeek Harness，也不会占满模型的记忆。**

[English](https://github.com/DumiFlex/dsh-clean-paste/blob/main/README.md) · **中文** · [日本語](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ja/README.md) · [Español](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/es/README.md) · [Français](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/fr/README.md) · [Deutsch](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/de/README.md) · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · [Português](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/pt/README.md)

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

模型一次只能记住有限的文本，这就是它的*上下文窗口*。粘贴一份 900 行的日志时，所有内容都会进入窗口，并随之后的每条消息重新发送。窗口较小的本地模型会变慢、忘记对话开头，或者空间不够用。

Clean Paste 是 [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh)（DSH）的插件。它把大段粘贴保存为工作区中的文件，并告诉模型里面有什么。模型随后只查看需要的那几行。

## 前后对比

针对同一份 900 行日志提出同一个问题，由家用电脑上的 Qwen4-35B-A3B 回答。

| 没有 Clean Paste | 使用 Clean Paste |
| --- | --- |
| ![输入框里全是日志，问题已经滚出视野](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![日志是问题上方的一张文件卡片，旁边写着节省了约 21K 个 token](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| 日志淹没了输入框，你的问题看不见了。 | 日志变成一张卡片，你的问题仍然看得见。 |
| ![回答之后，上下文窗口已使用 63%](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![找到同样的原因后，上下文窗口已使用 22%](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| 只问了一个问题，上下文窗口就用掉了 **63%**（右下角）。 | 找到了同样的原因，只用了 **22%**。 |

这 22% 大部分是 DSH 自带的指令和工具，每个对话里都有。

<details>
<summary>测量方式</summary>

DSH 0.3.0-rc.4，窗口为 131,072 个 token，一次不使用 Clean Paste，一次使用 0.4.2 版。两边各运行一次，模型是本地 Basalt 0.8.0 服务器上的 Qwen4-35B-A3B（NVFP4），token 数来自该服务器。使用插件时，模型搜索了日志，并读取了错误前后约 60 行。

| 发送给模型的 token | 没有 | 使用 |
| --- | --- | --- |
| 第一次请求 | 79,900 | 23,600 |
| 第一个回答，三次请求合计 | 243,100 | 76,300 |
| 第四个问题的请求 | 82,700 | 25,500 |

第一个回答在没有插件时用了 43 秒，使用插件时用了 23 秒。这只是粗略的参考：只运行了一次，而且两边模型采取的步骤不同。

图中的“~21K tokens saved”按每个 token 4 个字符估算。对于满是数字的日志，Qwen 需要更多 token，这一份约为 56,000 个。

</details>

## 安装

在 DSH 中打开 **插件 → 添加插件**，输入 `dsh-clean-paste`。也可以在终端中运行：

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

之后重启 DSH。需要 DSH 0.2.2-rc.5 或更高版本。

然后照常粘贴。超过 1,500 个字符或 30 行的文本会变成卡片，更短的仍是文本。

## 适用场景

- **日志和堆栈跟踪。** 模型会得到错误所在的行号和显眼的行，知道该看哪里。
- **较长的文件和文档**，而你只有一个问题要问。
- **本地模型**上下文窗口较小，或者电脑较慢、每个 token 都要读很久。
- **较长的对话**，因为粘贴的内容不会随每条消息重新发送。

如果模型需要完整的文本（例如翻译），就省不了什么。这时请用 <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> 粘贴，它始终粘贴纯文本。

## 模型看到的内容

你的消息里只有一个简短的引用：`@.dsh/pastes/PoolTimeoutError.log`。模型还会得到一份文件说明。下面是上图中的那一份，有删节：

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

另外还有两点让文本不占用上下文：

- **分小段读取。** 每次读取约返回 2,000 个 token，模型可以继续读取。如果没有这个限制，直接打开文件的模型一次最多会载入 50 KB。
- **精简旧的读取内容。** 两条消息之后，模型从文件中读到的内容会变成一行提示。你在聊天中仍能看到，模型也可以再次读取。

对于通过 DSH 的 + 按钮或拖放附加的大型文本文件，这两点同样有效。`cat` 等 shell 命令不受限制。

## 处理粘贴的内容

![在侧边栏中打开的一份日志，带有改为插入文本、复制引用和移除按钮](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **点击卡片**即可在侧边栏中打开粘贴的内容。你可以编辑、重命名、复制引用、改回文本或移除。
- **改主意了？** 卡片上方的“改为插入文本”会把内容放回消息中。移除卡片后，30 秒内可以撤销。
- **密码和密钥。** 粘贴内容疑似含有密码或密钥时，你会看到提醒。
- **发送之后**，卡片会消失，文件仍留在 `.dsh/pastes` 中，因为你的消息引用了它。该文件夹会加入 `.gitignore`。
- **图片。** 如果模型能查看图片，粘贴的图片会直接附加，否则保存为文件。如果安装了 modlens，对于这类模型，粘贴的图片由 modlens 接管，它会把自己那份副本的路径放进消息。
- **主题和语言。** 卡片和颜色都来自 DSH，因此 `dsh-claude-style` 等皮肤同样有效。插件支持 DSH 的全部八种语言，并跟随它的语言设置。侧边栏在 `dsh-better-sidebar` 中也能使用。
- **Pixel Mascots。** 安装 [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots)（需高于 1.2.1）后，粘贴 5,000 个 token 以上的内容时，会有一只宠物把它归档，并告诉你省了多少。它们还会得到纸帽子、回形针和幸运饼干。可以在它们设置的“宠物”中关闭。

## 设置

位于 **插件 → Clean Paste**。

![插件的设置页面](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

如果你的模型窗口很小，请先调低 **每次读取的 token 数**。

<details>
<summary>所有设置</summary>

| 设置 | 键名 | 默认值 | 作用 |
| --- | --- | --- | --- |
| 把大块粘贴转成文件 | `enableTextToFile` | 开 | 关闭后，所有粘贴都保持为文本 |
| 字符阈值 | `charThreshold` | `1500` | 字符数超过此值的粘贴会变成文件 |
| 行数阈值 | `lineThreshold` | `30` | 行数超过此值的粘贴会变成文件 |
| 智能文件名 | `smartAutoNaming` | 开 | 按首个标题或识别出的语言命名文件 |
| 疑似密钥时提醒 | `warnOnSecrets` | 开 | 粘贴内容疑似含有密码、密钥或令牌时提醒 |
| 粘贴的图片 | `imageMode` | 自动 (`file-for-non-vision`) | 自动、始终附加（`native`）或始终存为文件（`file-always`） |
| 每次读取的 token 数 | `readPageTokens` | `2000` | 模型每次读取最多得到的内容，`0` 表示不限制 |
| 限制读取的文件 | `readPageScope` | 粘贴和附加的文件 (`staged`) | 或所有文件（`all`） |
| 精简旧的读取内容 | `releaseOldReads` | 开 | 当可以释放约 1,500 个 token 时，把两条消息之前读取的内容替换为一行提示 |
| 保存目录 | `saveDir` | `.dsh/pastes` | 文件在工作区中的存放位置 |
| 最大粘贴体积（字节） | `maxPasteBytes` | `5242880` | 更大的粘贴保持为文本，并给出提示 |
| 归档会话时清理文件 | `cleanupOnSessionDelete` | 关 | 仅删除该会话中粘贴的文件 |
| 调试日志 | `debug` | 关 | 在浏览器控制台中写入更多信息 |

</details>

## 参与开发

[CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md) 介绍分支、检查和发布，[docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md) 介绍插件的结构。各版本的新内容见[更新日志](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md)。这些页面为英文。

采用 MIT 许可证。
