<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**Fügen Sie ein riesiges Log in DeepSeek Harness ein, ohne den Speicher des Modells zu füllen.**

[English](https://github.com/DumiFlex/dsh-clean-paste/blob/main/README.md) · [中文](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/zh/README.md) · [日本語](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ja/README.md) · [Español](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/es/README.md) · [Français](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/fr/README.md) · **Deutsch** · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · [Português](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/pt/README.md)

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

Ein Modell kann nur eine begrenzte Menge Text im Blick behalten, sein *Kontextfenster*. Wenn Sie ein Log mit 900 Zeilen einfügen, landet alles darin und wird mit jeder weiteren Nachricht erneut gesendet. Ein lokales Modell mit kleinem Fenster wird langsam, vergisst den Anfang des Chats oder hat keinen Platz mehr.

Clean Paste ist ein Plugin für [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) (DSH). Es speichert einen großen eingefügten Text als Datei in Ihrem Arbeitsbereich und sagt dem Modell, was darin steht. Das Modell schlägt dann nur die Zeilen nach, die es braucht.

## Vorher und nachher

Dieselbe Frage zum selben Log mit 900 Zeilen, beantwortet von Qwen4-35B-A3B auf einem PC zu Hause.

| Ohne Clean Paste | Mit Clean Paste |
| --- | --- |
| ![Das Nachrichtenfeld ist voller Log-Zeilen, die Frage ist aus dem Bild gescrollt](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![Das Log ist eine Dateikarte über der Frage, daneben steht, dass etwa 21K Token gespart wurden](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| Das Log überflutet das Nachrichtenfeld, und Ihre Frage ist nicht mehr zu sehen. | Das Log ist eine Karte, und Ihre Frage bleibt lesbar. |
| ![Nach der Antwort sind 63 % des Kontextfensters belegt](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![Dieselbe Ursache ist gefunden, und 22 % des Kontextfensters sind belegt](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| Nach einer Frage sind **63 %** des Kontextfensters belegt (unten rechts). | Dieselbe Ursache gefunden, mit **22 %** belegt. |

Der größte Teil dieser 22 % sind die Anweisungen und Werkzeuge von DSH selbst, die in jedem Chat dabei sind.

<details>
<summary>So wurde gemessen</summary>

DSH 0.3.0-rc.4 mit einem Fenster von 131.072 Token, einmal ohne Clean Paste und einmal mit Version 0.4.2. Beide Seiten liefen einmal, mit Qwen4-35B-A3B (NVFP4) auf einem lokalen Server mit Basalt 0.8.0, von dem auch die Tokenzahlen stammen. Mit dem Plugin durchsuchte das Modell das Log und las etwa 60 Zeilen rund um den Fehler.

| An das Modell gesendete Token | Ohne | Mit |
| --- | --- | --- |
| Erste Anfrage | 79.900 | 23.600 |
| Erste Antwort, alle drei Anfragen zusammen | 243.100 | 76.300 |
| Anfrage zur vierten Frage | 82.700 | 25.500 |

Die erste Antwort dauerte ohne das Plugin 43 Sekunden und mit ihm 23. Das ist nur ein grober Anhaltspunkt: Es war ein einziger Durchlauf, und das Modell ging auf beiden Seiten unterschiedlich vor.

Die „~21K tokens saved“ im Bild sind eine Schätzung mit 4 Zeichen pro Token. Bei einem Log voller Zahlen braucht Qwen mehr, für dieses etwa 56.000 Token.

</details>

## Installation

Öffnen Sie in DSH **Plugins → Plugin hinzufügen** und geben Sie `dsh-clean-paste` ein. Oder in einem Terminal:

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

Starten Sie DSH danach neu. Sie brauchen DSH 0.2.2-rc.5 oder neuer.

Fügen Sie dann wie gewohnt Text ein. Mehr als 1.500 Zeichen oder 30 Zeilen werden zu einer Karte, alles Kürzere bleibt Text.

## Wann es hilft

- **Logs und Stacktraces.** Das Modell bekommt die Zeilennummern der Fehler und die auffälligen Zeilen und weiß so, wo es nachsehen muss.
- **Lange Dateien und Dokumente**, zu denen Sie nur eine Frage haben.
- **Lokale Modelle** mit kleinem Kontextfenster oder ein langsamer Computer, der jedes Token lesen muss.
- **Lange Chats**, weil der eingefügte Text nicht mit jeder Nachricht erneut gesendet wird.

Es spart nichts, wenn das Modell den ganzen Text braucht, zum Beispiel zum Übersetzen. Fügen Sie ihn dann mit <kbd>Strg</kbd>/<kbd>Cmd</kbd>+<kbd>Umschalt</kbd>+<kbd>V</kbd> ein, das fügt immer reinen Text ein.

## Was das Modell sieht

Ihre Nachricht enthält eine kurze Erwähnung, `@.dsh/pastes/PoolTimeoutError.log`. Dazu bekommt das Modell eine Beschreibung der Datei. Das ist die aus den Bildern, gekürzt:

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

Zwei weitere Dinge halten den Text heraus:

- **Lesen in kleinen Teilen.** Ein Lesevorgang liefert etwa 2.000 Token, und das Modell kann mehr anfordern. Ohne diese Grenze würde ein Modell, das die Datei einfach öffnet, bis zu 50 KB auf einmal laden.
- **Ältere Lesevorgänge werden gekürzt.** Zwei Nachrichten später wird aus dem, was das Modell gelesen hat, ein einzeiliger Verweis. Im Chat sehen Sie es weiterhin, und das Modell kann es noch einmal lesen.

Beides gilt auch für große Textdateien, die Sie über die Schaltfläche + von DSH oder durch Hineinziehen anhängen. Shell-Befehle wie `cat` werden nicht begrenzt.

## Mit eingefügten Texten arbeiten

![Ein eingefügtes Log, in der Seitenleiste geöffnet, mit Schaltflächen zum Einfügen als Text, Kopieren der Erwähnung und Entfernen](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **Klicken Sie auf eine Karte**, um den Text in der Seitenleiste zu öffnen. Dort können Sie ihn bearbeiten, umbenennen, seine Erwähnung kopieren, ihn wieder als Text einsetzen oder entfernen.
- **Doch anders überlegt?** „Als Text einfügen“ über den Karten setzt den Text zurück in die Nachricht. Nach dem Entfernen einer Karte können Sie das 30 Sekunden lang rückgängig machen.
- **Passwörter und Schlüssel.** Sie werden gewarnt, wenn ein eingefügter Text so etwas zu enthalten scheint.
- **Nach dem Senden** verschwindet die Karte. Die Datei bleibt in `.dsh/pastes`, weil Ihre Nachricht auf sie verweist. Der Ordner wird in `.gitignore` eingetragen.
- **Bilder.** Ein eingefügtes Bild wird angehängt, wenn das Modell Bilder ansehen kann, und sonst als Datei gespeichert. Ist modlens installiert, übernimmt modlens für solche Modelle die eingefügten Bilder und setzt den Pfad seiner eigenen Kopie in die Nachricht.
- **Designs und Sprachen.** Karten und Farben kommen von DSH, deshalb wirken Skins wie `dsh-claude-style` auch auf sie. Das Plugin spricht alle acht Sprachen von DSH und folgt dessen Spracheinstellung. Die Seitenleiste funktioniert auch in `dsh-better-sidebar`.
- **Pixel Mascots.** Mit [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (neuer als 1.2.1) legt eines der Maskottchen eingefügte Texte ab 5.000 Token ab und sagt, wie viel das gespart hat. Dazu gibt es einen Papierhut, eine Büroklammer und einen Glückskeks. Abschalten lässt sich das in ihren Einstellungen unter Maskottchen.

## Einstellungen

Sie finden sie unter **Plugins → Clean Paste**.

![Die Einstellungsseite des Plugins](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

Wenn Ihr Modell ein sehr kleines Fenster hat, senken Sie zuerst **Token pro Lesevorgang**.

<details>
<summary>Alle Einstellungen</summary>

| Einstellung | Schlüssel | Standard | Was sie bewirkt |
| --- | --- | --- | --- |
| Große Texte in Dateien umwandeln | `enableTextToFile` | an | Ausgeschaltet bleibt jeder eingefügte Text einfach Text |
| Zeichengrenze | `charThreshold` | `1500` | Ein eingefügter Text mit mehr Zeichen wird zur Datei |
| Zeilengrenze | `lineThreshold` | `30` | Ein eingefügter Text mit mehr Zeilen wird zur Datei |
| Passende Dateinamen | `smartAutoNaming` | an | Benennt die Datei nach der ersten Überschrift oder der erkannten Sprache |
| Vor Geheimnissen warnen | `warnOnSecrets` | an | Warnt, wenn ein eingefügter Text ein Passwort, einen Schlüssel oder ein Token zu enthalten scheint |
| Eingefügte Bilder | `imageMode` | Automatisch (`file-for-non-vision`) | Automatisch, immer anhängen (`native`) oder immer als Datei speichern (`file-always`) |
| Token pro Lesevorgang | `readPageTokens` | `2000` | So viel bekommt das Modell höchstens auf einmal, `0` für keine Grenze |
| Lesen begrenzen bei | `readPageScope` | Eingefügte und angehängte Dateien (`staged`) | Oder jede Datei (`all`) |
| Ältere Lesevorgänge kürzen | `releaseOldReads` | an | Ersetzt, was vor zwei Nachrichten gelesen wurde, durch einen einzeiligen Verweis, sobald sich etwa 1.500 Token freigeben lassen |
| Speicherordner | `saveDir` | `.dsh/pastes` | Wohin die Dateien kommen, innerhalb des Arbeitsbereichs |
| Maximale Größe beim Einfügen (Bytes) | `maxPasteBytes` | `5242880` | Größere Inhalte bleiben Text, mit einem Hinweis |
| Dateien beim Archivieren einer Sitzung entfernen | `cleanupOnSessionDelete` | aus | Löscht nur die Dateien, die in dieser Sitzung eingefügt wurden |
| Debug-Protokoll | `debug` | aus | Zusätzliche Zeilen in der Browserkonsole |

</details>

## Mitarbeiten

[CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md) beschreibt Branches, Prüfungen und Releases, [docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md) den Aufbau des Plugins. Was in jeder Version neu ist, steht im [Changelog](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md). Diese Seiten sind auf Englisch.

MIT-Lizenz.
