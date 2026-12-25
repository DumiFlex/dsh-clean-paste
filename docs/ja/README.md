<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**巨大なログを DeepSeek Harness に貼り付けても、モデルの記憶はいっぱいになりません。**

[English](https://github.com/DumiFlex/dsh-clean-paste/blob/main/README.md) · [中文](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/zh/README.md) · **日本語** · [Español](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/es/README.md) · [Français](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/fr/README.md) · [Deutsch](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/de/README.md) · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · [Português](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/pt/README.md)

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

モデルが一度に覚えておけるテキストの量には限りがあり、これを*コンテキストウィンドウ*と呼びます。900 行のログを貼り付けると、そのすべてがここに入り、その後のメッセージのたびに再送信されます。ウィンドウの小さいローカルモデルは、遅くなったり、チャットの最初を忘れたり、容量が足りなくなったりします。

Clean Paste は [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh)（DSH）のプラグインです。大きな貼り付けをワークスペースのファイルとして保存し、その内容の概要をモデルに伝えます。モデルは必要な行だけを調べます。

## 使用前と使用後

同じ 900 行のログについての同じ質問に、自宅の PC で動く Qwen4-35B-A3B が答えたものです。

| Clean Paste なし | Clean Paste あり |
| --- | --- |
| ![入力欄がログの行で埋まり、質問が画面の外に出ている](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![ログが質問の上に 1 枚のファイルカードとして表示され、約 21K トークンを節約したと書かれている](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| ログが入力欄を埋めつくし、質問が見えなくなります。 | ログは 1 枚のカードになり、質問も読めます。 |
| ![回答後、コンテキストウィンドウの 63% を使用](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![同じ原因を見つけて、コンテキストウィンドウの使用量は 22%](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| 質問 1 つで、コンテキストウィンドウの **63%** を使っています（右下）。 | 同じ原因を見つけて、使用量は **22%** です。 |

この 22% の大部分は DSH 自身の指示とツールで、どのチャットにも含まれます。

<details>
<summary>測定方法</summary>

131,072 トークンのウィンドウを持つ DSH 0.3.0-rc.4 で、Clean Paste なしとバージョン 0.4.2 ありをそれぞれ 1 回実行しました。モデルはローカルの Basalt 0.8.0 サーバー上の Qwen4-35B-A3B（NVFP4）で、トークン数はこのサーバーの値です。プラグインありの場合、モデルはログを検索し、エラーの前後約 60 行を読みました。

| モデルに送信したトークン | なし | あり |
| --- | --- | --- |
| 最初のリクエスト | 79,900 | 23,600 |
| 最初の回答（3 回のリクエストの合計） | 243,100 | 76,300 |
| 4 つ目の質問のリクエスト | 82,700 | 25,500 |

最初の回答にかかった時間は、プラグインなしで 43 秒、ありで 23 秒でした。1 回だけの実行で、モデルの手順も両者で異なるため、おおよその目安です。

画像の「~21K tokens saved」は 1 トークン 4 文字とした概算です。数字の多いログでは Qwen はより多くのトークンを使い、このログでは約 56,000 トークンでした。

</details>

## インストール

DSH で **プラグイン → プラグインを追加** を開き、`dsh-clean-paste` と入力します。ターミナルからも追加できます。

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

その後、DSH を再起動してください。DSH 0.2.2-rc.5 以降が必要です。

あとはいつもどおり貼り付けるだけです。1,500 文字または 30 行を超えるテキストはカードになり、それより短いものはテキストのままです。

## 役立つ場面

- **ログとスタックトレース。** モデルはエラーの行番号と目立つ行を受け取るので、どこを見ればよいかがわかります。
- **長いファイルや文書**について、質問が 1 つあるだけのとき。
- **ローカルモデル**のコンテキストウィンドウが小さいときや、すべてのトークンを読むのに時間のかかる遅いパソコンを使っているとき。
- **長いチャット**。貼り付けた内容がメッセージのたびに再送信されません。

翻訳のように、モデルがテキスト全体を必要とする場合は節約になりません。そのときは <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> で貼り付けてください。常にプレーンテキストとして貼り付けられます。

## モデルに見えるもの

メッセージには `@.dsh/pastes/PoolTimeoutError.log` という短いメンションが入ります。モデルはそれと一緒にファイルの説明を受け取ります。次の例は上の画像のときのもので、一部を省略しています。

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

さらに 2 つのしくみが、テキストでコンテキストが埋まるのを防ぎます。

- **少しずつ読む。** 1 回の読み取りで返るのは約 2,000 トークンで、モデルは続きを求められます。この制限がないと、ファイルをそのまま開いたモデルは一度に最大 50 KB を読み込んでしまいます。
- **古い読み取り結果を短くする。** 2 つ後のメッセージから、モデルがファイルから読み取った内容は 1 行の案内に置き換わります。チャットには引き続き表示され、モデルはもう一度読むこともできます。

どちらも、DSH の + ボタンやドラッグで添付した大きなテキストファイルにも働きます。`cat` などのシェルコマンドは制限されません。

## 貼り付けた内容を扱う

![サイドバーで開いた貼り付け済みのログ。テキストとして挿入、メンションをコピー、削除のボタンがある](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **カードをクリック**すると、貼り付けた内容がサイドバーで開きます。編集、名前の変更、メンションのコピー、テキストへの差し戻し、削除ができます。
- **気が変わったら。** カードの上の「テキストとして挿入」で、内容をメッセージに戻せます。カードを削除してから 30 秒間は取り消せます。
- **パスワードとキー。** 貼り付けた内容に含まれていそうなときは警告が表示されます。
- **送信後**、カードは消えますが、メッセージが参照しているため、ファイルは `.dsh/pastes` に残ります。このフォルダーは `.gitignore` に追加されます。
- **画像。** モデルが画像を認識できる場合は添付し、できない場合はファイルとして保存します。modlens がインストールされている場合、そのようなモデルでは modlens が貼り付けた画像を受け取り、自分が作ったコピーのパスをメッセージに入れます。
- **テーマと言語。** カードと色は DSH のものなので、`dsh-claude-style` などのスキンも反映されます。プラグインは DSH の 8 つの言語すべてに対応し、DSH の言語設定に従います。サイドバーは `dsh-better-sidebar` の中でも動作します。
- **Pixel Mascots。** [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots)（1.2.1 より新しい版）があると、5,000 トークン以上の貼り付けをマスコットがファイルにしまい、どれだけ節約できたかを知らせます。紙の帽子、クリップ、フォーチュンクッキーも加わります。マスコットの設定の「マスコット」でオフにできます。

## 設定

**プラグイン → Clean Paste** にあります。

![プラグインの設定ページ](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

モデルのウィンドウがとても小さい場合は、まず **1 回の読み取りのトークン数** を下げてください。

<details>
<summary>すべての設定</summary>

| 設定 | キー | 既定値 | 内容 |
| --- | --- | --- | --- |
| 大きな貼り付けをファイルに変換 | `enableTextToFile` | オン | オフにすると、貼り付けはすべてテキストのまま残る |
| 文字数のしきい値 | `charThreshold` | `1500` | これより文字数の多い貼り付けはファイルになる |
| 行数のしきい値 | `lineThreshold` | `30` | これより行数の多い貼り付けはファイルになる |
| スマートなファイル名 | `smartAutoNaming` | オン | 最初の見出しや検出した言語からファイル名を付ける |
| 機密情報の警告 | `warnOnSecrets` | オン | パスワード、キー、トークンが含まれていそうなときに警告する |
| 貼り付けた画像 | `imageMode` | 自動 (`file-for-non-vision`) | 自動、常に添付（`native`）、常にファイルとして保存（`file-always`） |
| 1 回の読み取りのトークン数 | `readPageTokens` | `2000` | モデルが 1 回の読み取りで受け取る最大量。`0` で無制限 |
| 読み取りを制限する対象 | `readPageScope` | 貼り付けたファイルと添付ファイル (`staged`) | またはすべてのファイル（`all`） |
| 古い読み取り結果を短縮 | `releaseOldReads` | オン | 約 1,500 トークンを空けられるようになったら、2 つ前のメッセージで読んだ内容を 1 行の案内に置き換える |
| 保存先フォルダー | `saveDir` | `.dsh/pastes` | ファイルの保存先。ワークスペース内のフォルダー |
| 貼り付けの最大サイズ（バイト） | `maxPasteBytes` | `5242880` | これより大きい貼り付けはテキストのまま残り、通知が出る |
| セッションのアーカイブ時にファイルを削除 | `cleanupOnSessionDelete` | オフ | そのセッションで貼り付けたファイルだけを削除する |
| デバッグログ | `debug` | オフ | ブラウザーのコンソールに詳しい情報を出力する |

</details>

## 開発に参加する

ブランチ、チェック、リリースについては [CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md)、プラグインのしくみについては [docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md) をご覧ください。各バージョンの変更点は[変更履歴](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md)にあります。いずれも英語です。

MIT ライセンスです。
