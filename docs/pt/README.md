<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**Cole um log enorme no DeepSeek Harness sem encher a memória do modelo.**

[English](https://github.com/DumiFlex/dsh-clean-paste/blob/main/README.md) · [中文](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/zh/README.md) · [日本語](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ja/README.md) · [Español](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/es/README.md) · [Français](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/fr/README.md) · [Deutsch](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/de/README.md) · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · **Português**

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

Um modelo só consegue manter em mente uma quantidade limitada de texto, a sua *janela de contexto*. Quando você cola um log de 900 linhas, tudo entra ali e é enviado de novo com cada mensagem seguinte. Um modelo local com uma janela pequena fica lento, esquece o começo do chat ou fica sem espaço.

O Clean Paste é um plug-in para o [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) (DSH). Ele salva um texto colado grande como arquivo no seu espaço de trabalho e diz ao modelo o que há nele. O modelo consulta então só as linhas de que precisa.

## Antes e depois

A mesma pergunta sobre o mesmo log de 900 linhas, respondida pelo Qwen4-35B-A3B em um PC doméstico.

| Sem o Clean Paste | Com o Clean Paste |
| --- | --- |
| ![A caixa de mensagem está cheia de linhas de log e a pergunta saiu da tela](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![O log é um cartão de arquivo acima da pergunta, com uma linha dizendo que cerca de 21K tokens foram economizados](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| O log inunda a caixa de mensagem e a sua pergunta some da tela. | O log é um cartão, e a sua pergunta continua legível. |
| ![Depois da resposta, 63% da janela de contexto está em uso](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![Com a mesma causa encontrada, 22% da janela de contexto está em uso](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| Depois de uma pergunta, **63%** da janela de contexto está em uso (embaixo à direita). | A mesma causa encontrada, com **22%** em uso. |

A maior parte desses 22% são as instruções e ferramentas do próprio DSH, presentes em todo chat.

<details>
<summary>Como isso foi medido</summary>

DSH 0.3.0-rc.4 com uma janela de 131.072 tokens, uma vez sem o Clean Paste e uma vez com a versão 0.4.2. Cada lado rodou uma vez, com o Qwen4-35B-A3B (NVFP4) em um servidor local Basalt 0.8.0, de onde vêm as contagens de tokens. Com o plug-in, o modelo pesquisou no log e leu cerca de 60 linhas ao redor do erro.

| Tokens enviados ao modelo | Sem | Com |
| --- | --- | --- |
| Primeira solicitação | 79.900 | 23.600 |
| Primeira resposta, as três solicitações juntas | 243.100 | 76.300 |
| Solicitação da quarta pergunta | 82.700 | 25.500 |

A primeira resposta levou 43 segundos sem o plug-in e 23 com ele. É só uma referência aproximada: foi uma única execução, e o modelo seguiu passos diferentes em cada lado.

O “~21K tokens saved” da imagem é uma estimativa de 4 caracteres por token. O Qwen precisa de mais para um log cheio de números, cerca de 56.000 tokens para este.

</details>

## Instalação

No DSH, abra **Plug-ins → Adicionar plug-in** e digite `dsh-clean-paste`. Ou em um terminal:

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

Depois, reinicie o DSH. Você precisa do DSH 0.2.2-rc.5 ou mais recente.

Em seguida, cole como de costume. Um texto com mais de 1.500 caracteres ou 30 linhas vira um cartão; o que for mais curto continua como texto.

## Quando ajuda

- **Logs e rastreamentos de pilha.** O modelo recebe os números das linhas com erros e as linhas que chamam a atenção, então sabe onde procurar.
- **Arquivos e documentos longos** sobre os quais você só tem uma pergunta.
- **Modelos locais** com uma janela de contexto pequena, ou um computador lento que precisa ler cada token.
- **Chats longos**, porque o texto colado não é enviado de novo com cada mensagem.

Não economiza nada quando o modelo precisa do texto inteiro, por exemplo para traduzi-lo. Nesse caso, cole com <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd>, que sempre cola texto simples.

## O que o modelo vê

Sua mensagem leva uma menção curta, `@.dsh/pastes/PoolTimeoutError.log`. Junto com ela, o modelo recebe uma descrição do arquivo. Esta é a das imagens, abreviada:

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

Mais duas coisas mantêm o texto fora:

- **Leitura em partes pequenas.** Uma leitura devolve cerca de 2.000 tokens, e o modelo pode pedir mais. Sem isso, um modelo que simplesmente abre o arquivo carregaria até 50 KB de uma vez.
- **Leituras antigas são encurtadas.** Duas mensagens depois, o que o modelo leu do arquivo vira uma referência de uma linha. Você continua vendo tudo no chat, e o modelo pode ler de novo.

As duas coisas também valem para arquivos de texto grandes que você anexa com o botão + do DSH ou arrastando. Comandos de shell como `cat` não são limitados.

## Trabalhar com o que você colou

![Um log colado aberto na barra lateral, com botões para inserir como texto, copiar a menção ou remover](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **Clique em um cartão** para abrir o texto colado na barra lateral. Lá você pode editar, renomear, copiar a menção, colocar de volta como texto ou remover.
- **Mudou de ideia?** “Inserir como texto”, acima dos cartões, coloca o conteúdo de volta na mensagem. Depois de remover um cartão, você tem 30 segundos para desfazer.
- **Senhas e chaves.** Você recebe um aviso quando o conteúdo colado parece ter uma.
- **Depois do envio**, o cartão some e o arquivo fica em `.dsh/pastes`, porque a sua mensagem aponta para ele. A pasta é adicionada ao `.gitignore`.
- **Imagens.** Uma imagem colada é anexada se o modelo conseguir ver imagens; caso contrário, é salva como arquivo. Com o modlens instalado, é ele que cuida das imagens coladas para esses modelos e coloca na mensagem o caminho da própria cópia.
- **Temas e idiomas.** Os cartões e as cores são os do DSH, então visuais como `dsh-claude-style` também valem para eles. O plug-in fala os oito idiomas do DSH e segue a configuração de idioma dele. A barra lateral também funciona dentro do `dsh-better-sidebar`.
- **Pixel Mascots.** Com o [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (mais novo que a 1.2.1), um dos mascotes arquiva textos colados de 5.000 tokens ou mais e diz quanto isso economizou. Eles também ganham um chapéu de papel, um clipe e um biscoito da sorte. Dá para desativar nas configurações deles, em Mascotes.

## Configurações

Elas ficam em **Plug-ins → Clean Paste**.

![A página de configurações do plug-in](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

Se o seu modelo tem uma janela muito pequena, reduza primeiro **Tokens por leitura**.

<details>
<summary>Todas as configurações</summary>

| Configuração | Chave | Padrão | O que faz |
| --- | --- | --- | --- |
| Converter textos grandes em arquivos | `enableTextToFile` | ativado | Desativado, todo texto colado continua como texto |
| Limite de caracteres | `charThreshold` | `1500` | Um texto colado com mais caracteres vira um arquivo |
| Limite de linhas | `lineThreshold` | `30` | Um texto colado com mais linhas vira um arquivo |
| Nomes de arquivo inteligentes | `smartAutoNaming` | ativado | Dá nome ao arquivo pelo primeiro título ou pela linguagem detectada |
| Avisar sobre dados secretos | `warnOnSecrets` | ativado | Avisa quando o conteúdo colado parece ter uma senha, uma chave ou um token |
| Imagens coladas | `imageMode` | Automático (`file-for-non-vision`) | Automático, sempre anexar (`native`) ou sempre salvar como arquivo (`file-always`) |
| Tokens por leitura | `readPageTokens` | `2000` | O máximo que o modelo recebe em uma leitura; `0` para não ter limite |
| Limitar a leitura de | `readPageScope` | Arquivos colados e anexados (`staged`) | Ou todos os arquivos (`all`) |
| Encurtar leituras antigas | `releaseOldReads` | ativado | Troca o que foi lido duas mensagens atrás por uma referência de uma linha, assim que der para liberar cerca de 1.500 tokens |
| Pasta de salvamento | `saveDir` | `.dsh/pastes` | Onde os arquivos ficam, dentro do espaço de trabalho |
| Tamanho máximo do conteúdo colado (bytes) | `maxPasteBytes` | `5242880` | Conteúdos maiores continuam como texto, com um aviso |
| Remover os arquivos ao arquivar uma sessão | `cleanupOnSessionDelete` | desativado | Exclui apenas os arquivos colados nessa sessão |
| Registro de depuração | `debug` | desativado | Linhas extras no console do navegador |

</details>

## Contribuir

O [CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md) explica os branches, as verificações e as versões, e o [docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md), como o plug-in é feito. As novidades de cada versão estão no [registro de alterações](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md). Essas páginas estão em inglês.

Licença MIT.
