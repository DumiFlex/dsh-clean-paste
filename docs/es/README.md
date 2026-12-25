<div align="center">

<img src="https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/icon.svg" width="72" alt="">

# Clean Paste

**Pegue un registro enorme en DeepSeek Harness sin llenar la memoria del modelo.**

[English](https://github.com/DumiFlex/dsh-clean-paste/blob/main/README.md) · [中文](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/zh/README.md) · [日本語](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ja/README.md) · **Español** · [Français](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/fr/README.md) · [Deutsch](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/de/README.md) · [Русский](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/ru/README.md) · [Português](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/pt/README.md)

[![npm](https://img.shields.io/npm/v/dsh-clean-paste)](https://www.npmjs.com/package/dsh-clean-paste)
[![CI](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/DumiFlex/dsh-clean-paste/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](https://github.com/DumiFlex/dsh-clean-paste/blob/main/LICENSE)

</div>

Un modelo solo puede tener presente una cantidad limitada de texto, su *ventana de contexto*. Cuando pega un registro de 900 líneas, todo entra ahí y se vuelve a enviar con cada mensaje posterior. Un modelo local con una ventana pequeña se vuelve lento, olvida el principio del chat o se queda sin espacio.

Clean Paste es un complemento para [DeepSeek Harness](https://www.npmjs.com/package/@deepseek-ai/dsh) (DSH). Guarda un texto pegado grande como archivo en su espacio de trabajo y le dice al modelo qué contiene. El modelo consulta entonces solo las líneas que necesita.

## Antes y después

La misma pregunta sobre el mismo registro de 900 líneas, respondida por Qwen4-35B-A3B en un PC doméstico.

| Sin Clean Paste | Con Clean Paste |
| --- | --- |
| ![El cuadro de mensaje está lleno de líneas de registro y la pregunta ya no se ve](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-paste.png) | ![El registro es una tarjeta de archivo encima de la pregunta, con una línea que dice que se ahorraron unos 21K tokens](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-paste.png) |
| El registro inunda el cuadro de mensaje y su pregunta desaparece de la vista. | El registro es una tarjeta y su pregunta se sigue leyendo. |
| ![Después de la respuesta, el 63 % de la ventana de contexto está en uso](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/before-answer.png) | ![Con la misma causa encontrada, el 22 % de la ventana de contexto está en uso](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/after-answer.png) |
| Tras una sola pregunta, el **63 %** de la ventana de contexto está en uso (abajo a la derecha). | La misma causa encontrada, con un **22 %** en uso. |

La mayor parte de ese 22 % son las instrucciones y herramientas propias de DSH, presentes en todos los chats.

<details>
<summary>Cómo se midió</summary>

DSH 0.3.0-rc.4 con una ventana de 131 072 tokens, una vez sin Clean Paste y otra con la versión 0.4.2. Cada lado se ejecutó una vez, con Qwen4-35B-A3B (NVFP4) en un servidor local Basalt 0.8.0, del que proceden los recuentos de tokens. Con el complemento, el modelo buscó en el registro y leyó unas 60 líneas alrededor del error.

| Tokens enviados al modelo | Sin | Con |
| --- | --- | --- |
| Primera solicitud | 79.900 | 23.600 |
| Primera respuesta, las tres solicitudes juntas | 243.100 | 76.300 |
| Solicitud de la cuarta pregunta | 82.700 | 25.500 |

La primera respuesta tardó 43 segundos sin el complemento y 23 con él. Es solo una orientación: fue una única ejecución y el modelo siguió pasos distintos en cada lado.

El «~21K tokens saved» de la imagen es una estimación de 4 caracteres por token. Qwen necesita más para un registro lleno de números, unos 56 000 tokens para este.

</details>

## Instalación

En DSH, abra **Complementos → Agregar complemento** y escriba `dsh-clean-paste`. O en un terminal:

```
dsh plugin --profile web     add dsh-clean-paste
dsh plugin --profile desktop add dsh-clean-paste
```

Después, reinicie DSH. Necesita DSH 0.2.2-rc.5 o posterior.

Luego pegue como siempre. Un texto de más de 1500 caracteres o 30 líneas se convierte en una tarjeta; lo más corto se queda como texto.

## Cuándo ayuda

- **Registros y trazas de error.** El modelo recibe los números de línea de los errores y las líneas que llaman la atención, así que sabe dónde mirar.
- **Archivos y documentos largos** sobre los que solo tiene una pregunta.
- **Modelos locales** con una ventana de contexto pequeña, o un ordenador lento que tiene que leer cada token.
- **Chats largos**, porque lo pegado no se vuelve a enviar con cada mensaje.

No ahorra nada cuando el modelo necesita el texto completo, por ejemplo para traducirlo. En ese caso, pegue con <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Mayús</kbd>+<kbd>V</kbd>, que siempre pega texto sin formato.

## Qué ve el modelo

Su mensaje lleva una mención corta, `@.dsh/pastes/PoolTimeoutError.log`. Junto a ella, el modelo recibe una descripción del archivo. Esta es la de las imágenes, abreviada:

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

Hay dos cosas más que mantienen el texto fuera:

- **Lectura en partes pequeñas.** Una lectura devuelve unos 2000 tokens y el modelo puede pedir más. Sin esto, un modelo que simplemente abre el archivo cargaría hasta 50 KB de una vez.
- **Las lecturas antiguas se acortan.** Dos mensajes después, lo que el modelo leyó del archivo se convierte en una referencia de una línea. Usted lo sigue viendo en el chat y el modelo puede volver a leerlo.

Ambas cosas funcionan también con los archivos de texto grandes que adjunta con el botón + de DSH o arrastrándolos. Los comandos de shell como `cat` no tienen límite.

## Trabajar con lo pegado

![Un registro pegado abierto en la barra lateral, con botones para insertarlo como texto, copiar la mención o quitarlo](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/sidebar.png)

- **Haga clic en una tarjeta** para abrir lo pegado en la barra lateral. Allí puede editarlo, cambiarle el nombre, copiar su mención, devolverlo como texto o quitarlo.
- **¿Ha cambiado de idea?** «Insertar como texto», encima de las tarjetas, devuelve lo pegado al mensaje. Después de quitar una tarjeta tiene 30 segundos para deshacerlo.
- **Contraseñas y claves.** Recibe un aviso cuando lo pegado parece contener alguna.
- **Después de enviar**, la tarjeta desaparece y el archivo se queda en `.dsh/pastes`, porque su mensaje apunta a él. La carpeta se añade a `.gitignore`.
- **Imágenes.** Una imagen pegada se adjunta si el modelo puede ver imágenes y, si no, se guarda como archivo. Si modlens está instalado, es modlens quien se encarga de las imágenes pegadas para esos modelos y pone en el mensaje la ruta de su propia copia.
- **Temas e idiomas.** Las tarjetas y los colores son los de DSH, así que las apariencias como `dsh-claude-style` también les afectan. El complemento habla los ocho idiomas de DSH y sigue su ajuste de idioma. La barra lateral también funciona dentro de `dsh-better-sidebar`.
- **Pixel Mascots.** Con [Pixel Mascots](https://www.npmjs.com/package/dsh-pixel-mascots) (posterior a 1.2.1), una de las mascotas archiva los textos pegados de 5000 tokens o más y dice cuánto se ha ahorrado. También reciben un gorro de papel, un clip y una galleta de la fortuna. Se puede desactivar en sus ajustes, en Mascotas.

## Configuración

La encontrará en **Complementos → Clean Paste**.

![La página de configuración del complemento](https://raw.githubusercontent.com/DumiFlex/dsh-clean-paste/main/docs/images/settings.png)

Si su modelo tiene una ventana muy pequeña, reduzca primero **Tokens por lectura**.

<details>
<summary>Todos los ajustes</summary>

| Ajuste | Clave | Predeterminado | Qué hace |
| --- | --- | --- | --- |
| Convertir textos grandes en archivos | `enableTextToFile` | activado | Desactivado, todo lo pegado se queda como texto |
| Límite de caracteres | `charThreshold` | `1500` | Un texto pegado con más caracteres se convierte en archivo |
| Límite de líneas | `lineThreshold` | `30` | Un texto pegado con más líneas se convierte en archivo |
| Nombres de archivo inteligentes | `smartAutoNaming` | activado | Nombra el archivo según su primer título o el lenguaje detectado |
| Avisar de datos secretos | `warnOnSecrets` | activado | Avisa cuando lo pegado parece contener una contraseña, una clave o un token |
| Imágenes pegadas | `imageMode` | Automático (`file-for-non-vision`) | Automático, adjuntar siempre (`native`) o guardar siempre como archivo (`file-always`) |
| Tokens por lectura | `readPageTokens` | `2000` | Lo máximo que el modelo recibe en una lectura; `0` para no tener límite |
| Limitar la lectura de | `readPageScope` | Archivos pegados y adjuntos (`staged`) | O todos los archivos (`all`) |
| Acortar lecturas antiguas | `releaseOldReads` | activado | Sustituye lo leído hace dos mensajes por una referencia de una línea, en cuanto se puedan liberar unos 1500 tokens |
| Carpeta de guardado | `saveDir` | `.dsh/pastes` | Dónde se guardan los archivos, dentro del espacio de trabajo |
| Tamaño máximo de lo pegado (bytes) | `maxPasteBytes` | `5242880` | Si es más grande, se queda como texto, con un aviso |
| Eliminar los archivos al archivar una sesión | `cleanupOnSessionDelete` | desactivado | Elimina solo los archivos pegados en esa sesión |
| Registro de depuración | `debug` | desactivado | Líneas adicionales en la consola del navegador |

</details>

## Colaborar

[CONTRIBUTING.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CONTRIBUTING.md) explica las ramas, las comprobaciones y las versiones, y [docs/DETAIL.md](https://github.com/DumiFlex/dsh-clean-paste/blob/main/docs/DETAIL.md) cómo está hecho el complemento. Las novedades de cada versión están en el [registro de cambios](https://github.com/DumiFlex/dsh-clean-paste/blob/main/CHANGELOG.md). Estas páginas están en inglés.

Licencia MIT.
