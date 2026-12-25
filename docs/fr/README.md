<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**Collez un énorme journal dans DeepSeek Harness sans saturer la mémoire du modèle.**

[English](https://github.com/DumiFlex/dsh-clean-paste/blob/main/README.md) · [中文](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/zh/README.md) · [日本語](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ja/README.md) · [Español](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/es/README.md) · **Français** · [Deutsch](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/de/README.md) · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · [Português](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/pt/README.md)

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

Un modèle ne peut garder en tête qu’une quantité limitée de texte, sa *fenêtre de contexte*. Quand vous collez un journal de 900 lignes, tout y entre et repart avec chaque message suivant. Un modèle local doté d’une petite fenêtre ralentit, oublie le début du chat ou n’a plus de place.

Clean Paste est un plugin pour [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) (DSH). Il enregistre un gros texte collé dans un fichier de votre espace de travail et dit au modèle ce qu’il contient. Le modèle ne consulte alors que les lignes dont il a besoin.

## Avant et après

La même question sur le même journal de 900 lignes, avec la réponse de Qwen4-35B-A3B sur un PC personnel.

| Sans Clean Paste | Avec Clean Paste |
| --- | --- |
| ![La zone de message est pleine de lignes de journal et la question n’est plus visible](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![Le journal est une carte de fichier au-dessus de la question, avec une ligne indiquant qu’environ 21K tokens ont été économisés](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| Le journal envahit la zone de message et votre question disparaît. | Le journal est une carte et votre question reste lisible. |
| ![Après la réponse, 63 % de la fenêtre de contexte est utilisée](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![La même cause est trouvée et 22 % de la fenêtre de contexte est utilisée](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| Après une seule question, **63 %** de la fenêtre de contexte est utilisée (en bas à droite). | La même cause est trouvée, avec **22 %** d’utilisation. |

La plus grande partie de ces 22 % vient des instructions et des outils de DSH, présents dans chaque chat.

<details>
<summary>Comment cela a été mesuré</summary>

DSH 0.3.0-rc.4 avec une fenêtre de 131 072 tokens, une fois sans Clean Paste et une fois avec la version 0.4.2. Un seul essai de chaque côté, avec Qwen4-35B-A3B (NVFP4) sur un serveur local Basalt 0.8.0, qui a fourni le nombre de tokens. Avec le plugin, le modèle a fait une recherche dans le journal et lu environ 60 lignes autour de l’erreur.

| Tokens envoyés au modèle | Sans | Avec |
| --- | --- | --- |
| Première requête | 79 900 | 23 600 |
| Première réponse, les trois requêtes réunies | 243 100 | 76 300 |
| Requête de la quatrième question | 82 700 | 25 500 |

La première réponse a pris 43 secondes sans le plugin et 23 avec lui. Ce n’est qu’un ordre de grandeur : il s’agit d’un seul essai, et le modèle n’a pas suivi les mêmes étapes des deux côtés.

Les « ~21K tokens saved » de l’image sont une estimation à 4 caractères par token. Qwen en demande davantage pour un journal plein de chiffres, environ 56 000 tokens pour celui-ci.

</details>

## Installation

Dans DSH, ouvrez **Plugins → Ajouter un plugin** et saisissez `dsh-clean-paste`. Ou dans un terminal :

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

Redémarrez ensuite DSH. Il vous faut DSH 0.2.2-rc.5 ou une version plus récente.

Collez ensuite comme d’habitude. Un texte de plus de 1 500 caractères ou de 30 lignes devient une carte, un texte plus court reste du texte.

## Quand c’est utile

- **Journaux et traces d’appels.** Le modèle reçoit les numéros de ligne des erreurs et les lignes qui sortent du lot, il sait donc où regarder.
- **Longs fichiers et documents** sur lesquels vous avez juste une question.
- **Modèles locaux** avec une petite fenêtre de contexte, ou ordinateur lent qui doit lire chaque token.
- **Longs chats**, car le texte collé n’est pas renvoyé avec chaque message.

Vous n’économisez rien quand le modèle a besoin de tout le texte, par exemple pour le traduire. Collez alors avec <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Maj</kbd>+<kbd>V</kbd>, qui colle toujours du texte brut.

## Ce que voit le modèle

Votre message contient une courte mention, `@.dsh/pastes/PoolTimeoutError.log`. Le modèle reçoit en plus une description du fichier. Voici celle des images, raccourcie :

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

Deux autres mécanismes gardent le texte à l’écart :

- **Lecture par petites parties.** Une lecture renvoie environ 2 000 tokens, et le modèle peut demander la suite. Sans cela, un modèle qui ouvre simplement le fichier chargerait jusqu’à 50 Ko d’un coup.
- **Les anciennes lectures sont raccourcies.** Deux messages plus tard, ce que le modèle a lu dans le fichier devient un renvoi d’une ligne. Vous le voyez toujours dans le chat, et le modèle peut le relire.

Les deux s’appliquent aussi aux gros fichiers texte que vous joignez avec le bouton + de DSH ou par glisser-déposer. Les commandes du shell comme `cat` ne sont pas limitées.

## Travailler avec vos textes collés

![Un journal collé ouvert dans la barre latérale, avec des boutons pour l’insérer comme texte, copier la mention ou le retirer](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **Cliquez sur une carte** pour ouvrir le texte collé dans la barre latérale. Vous pouvez y modifier le texte, le renommer, copier sa mention, le remettre comme texte ou le retirer.
- **Vous avez changé d’avis ?** « Insérer comme texte », au-dessus des cartes, remet le contenu dans le message. Après le retrait d’une carte, vous avez 30 secondes pour l’annuler.
- **Mots de passe et clés.** Un avertissement s’affiche quand un texte collé semble en contenir.
- **Après l’envoi**, la carte disparaît et le fichier reste dans `.dsh/pastes`, car votre message y renvoie. Le dossier est ajouté à `.gitignore`.
- **Images.** Une image collée est jointe si le modèle peut voir les images, sinon elle est enregistrée dans un fichier. Si modlens est installé, c’est lui qui prend en charge les images collées pour ces modèles et place le chemin de sa propre copie dans le message.
- **Thèmes et langues.** Les cartes et les couleurs sont celles de DSH, les habillages comme `dsh-claude-style` s’y appliquent donc aussi. Le plugin parle les huit langues de DSH et suit son réglage de langue. La barre latérale fonctionne aussi dans `dsh-better-sidebar`.
- **Pixel Mascots.** Avec [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (après la 1.2.1), une des mascottes classe les textes collés de 5 000 tokens ou plus et dit combien cela a économisé. Elles reçoivent aussi un chapeau en papier, un trombone et un biscuit chinois. Cela se désactive dans leurs réglages, sous Mascottes.

## Paramètres

Vous les trouverez sous **Plugins → Clean Paste**.

![La page de paramètres du plugin](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

Si votre modèle a une très petite fenêtre, réduisez d’abord **Tokens par lecture**.

<details>
<summary>Tous les paramètres</summary>

| Paramètre | Clé | Par défaut | Effet |
| --- | --- | --- | --- |
| Convertir les gros collages en fichiers | `enableTextToFile` | activé | Désactivé, tout texte collé reste du texte |
| Seuil de caractères | `charThreshold` | `1500` | Un texte collé qui compte plus de caractères devient un fichier |
| Seuil de lignes | `lineThreshold` | `30` | Un texte collé qui compte plus de lignes devient un fichier |
| Noms de fichiers intelligents | `smartAutoNaming` | activé | Nomme le fichier d’après son premier titre ou le langage détecté |
| Signaler les secrets | `warnOnSecrets` | activé | Avertit quand un texte collé semble contenir un mot de passe, une clé ou un jeton |
| Images collées | `imageMode` | Automatique (`file-for-non-vision`) | Automatique, toujours joindre (`native`) ou toujours enregistrer dans un fichier (`file-always`) |
| Tokens par lecture | `readPageTokens` | `2000` | Le maximum que le modèle reçoit en une lecture, `0` pour aucune limite |
| Limiter la lecture de | `readPageScope` | Fichiers collés et joints (`staged`) | Ou tous les fichiers (`all`) |
| Raccourcir les anciennes lectures | `releaseOldReads` | activé | Remplace ce qui a été lu deux messages plus tôt par un renvoi d’une ligne, dès qu’environ 1 500 tokens peuvent être libérés |
| Dossier d’enregistrement | `saveDir` | `.dsh/pastes` | Où vont les fichiers, dans l’espace de travail |
| Taille maximale du collage (octets) | `maxPasteBytes` | `5242880` | Un contenu plus gros reste du texte, avec un avis |
| Supprimer les fichiers à l’archivage d’une session | `cleanupOnSessionDelete` | désactivé | Supprime uniquement les fichiers collés dans cette session |
| Journal de débogage | `debug` | désactivé | Lignes supplémentaires dans la console du navigateur |

</details>

## Contribuer

[CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md) décrit les branches, les vérifications et les versions, et [docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md) la construction du plugin. Les nouveautés de chaque version sont dans le [journal des modifications](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md). Ces pages sont en anglais.

Licence MIT.
