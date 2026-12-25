/* dsh-clean-paste — client (WebUI) entry.
 *
 * Registers:
 *   - conversation.input.attachments -> DSH's own attachment bar, fed with the
 *                                       user's attachments AND the staged pastes
 *   - conversation.input.left        -> invisible paste guard (gets setDraft)
 *   - sidebar.right.pane.tab         -> editor / preview for one staged file
 *   - plugins.bundle.config          -> settings card
 *
 * Looks: nothing here imitates DSH. Tiles are rendered by DSH's component, buttons
 * by its primitives, colours come from its --dsw-* variables, which skins such as
 * dsh-claude-style redefine. So no theme needs special treatment.
 *
 * Tiles are plugin-owned drafts in localStorage, keyed by session id.
 */
window.__ModuleLoader__.load({
  id: 'dsh-clean-paste',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, useSyncExternalStore } = React;
    const API = '/dsh-clean-paste';
    const LS_PREFIX = 'dcp:cards:';

    const DEFAULTS = {
      enableTextToFile: true, charThreshold: 1500, lineThreshold: 30,
      smartAutoNaming: true, imageMode: 'file-for-non-vision', saveDir: '.dsh/pastes',
      warnOnSecrets: true, cleanupOnSessionDelete: false,
      maxPasteBytes: 5 * 1024 * 1024, readPageTokens: 2000, readPageScope: 'staged', releaseOldReads: true, debug: false,
    };
    let SETTINGS = { ...DEFAULTS };
    // Read at start, when the window regains focus, when the settings card closes
    // and after each paste, so an edit on the Plugins page applies without a reload.
    async function loadSettings() {
      try {
        const r = await fetch(API + '/config', { credentials: 'same-origin' });
        if (r.ok) { const j = await r.json(); SETTINGS = Object.assign({ ...DEFAULTS }, j); }
      } catch {}
    }

    // HMR re-evaluates this module WITHOUT running the previous apply()'s
    // teardown, so the old registrations (tab type, locale namespace) stay in
    // the host registry and a fresh register throws "already registered",
    // leaving the stale definition live. Keep the latest disposer on
    // globalThis (it survives module re-evaluation) and dispose before
    // registering again; a production load registers once and never hits this.
    function reapplySafe(key, register, cleanups) {
      const bag = (typeof globalThis !== 'undefined') ? (globalThis.__dcpReg || (globalThis.__dcpReg = {})) : null;
      if (bag && typeof bag[key] === 'function') { try { bag[key](); } catch {} }
      const dispose = register();
      if (bag) bag[key] = typeof dispose === 'function' ? dispose : null;
      if (typeof dispose === 'function') cleanups.push(dispose);
    }

    // ---------------- CSS (scoped under .dcp-) ----------------
    // Layout only; every colour is one of DSH's variables.
    const CSS = [
      // Bar: the clickable cards are DSH's own, this only adds the affordance.
      '.dcp-bar{display:contents}',
      // Claude Style shows images at 140px and keeps the row that high even without
      // one. Use the height of the file cards (64px); the width stays Claude Style's.
      'body[data-dsh-claude-style] .dcp-bar [data-dsh-claude-part=attachment-rail]{min-height:0!important}',
      'body[data-dsh-claude-style] .dcp-bar [data-dsh-claude-part=attachment-item]:has(>[data-dsh-claude-part=attachment-image-item]){box-sizing:border-box!important;height:64px!important;min-height:0!important}',
      'body[data-dsh-claude-style] .dcp-bar :is([data-dsh-claude-part=attachment-image-item],[data-dsh-claude-part=attachment-thumbnail]){box-sizing:border-box!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important}',
      '[data-dcp-open]{cursor:pointer}',
      '[data-dcp-open]:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '[data-dcp-open]:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
      // Status line above the cards.
      '.dcp-status{display:flex;flex-wrap:wrap;align-items:center;gap:2px 10px;min-width:0;padding:2px 14px 0;margin-bottom:-6px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-tertiary)}',
      // Claude Style draws the box around the cards only, so the line sits above it.
      'body[data-dsh-claude-style] .dcp-status{margin:0 0 4px}',
      '.dcp-status-warn{color:var(--dsw-alias-state-warn-label,var(--dsw-alias-state-warn-primary))}',
      '.dcp-link{padding:0;border:0;background:none;font:inherit;color:var(--dsw-alias-label-secondary);text-decoration:underline;text-underline-offset:2px;cursor:pointer}',
      '.dcp-link:hover{color:var(--dsw-alias-label-primary)}',
      '.dcp-link:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;border-radius:2px}',
      // Only used when DSH's bar cannot be found.
      '.dcp-plain{display:flex;flex-wrap:wrap;gap:6px;padding:4px 12px 0}',
      '.dcp-plain>span{display:inline-flex;gap:6px;padding:3px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;font-size:12px;color:var(--dsw-alias-label-primary)}',
      // Sidebar panel.
      '.dcp-panel{display:flex;flex-direction:column;height:100%;min-height:0;box-sizing:border-box;color:var(--dsw-alias-label-primary);font-size:13px}',
      '.dcp-head{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.dcp-name{flex:1 1 160px;min-width:0;height:28px;box-sizing:border-box;padding:0 6px;margin-left:-6px;border:1px solid transparent;border-radius:6px;background:transparent;color:inherit;font:inherit;font-weight:600;text-overflow:ellipsis}',
      '.dcp-name:hover{border-color:var(--dsw-alias-border-l2)}',
      '.dcp-name:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}',
      '.dcp-actions{display:flex;flex-wrap:wrap;gap:4px}',
      '.dcp-body{flex:1;display:flex;min-height:0}',
      '.dcp-gutter{flex:none;margin:0;padding:10px 8px 10px 12px;overflow:hidden;text-align:right;white-space:pre;user-select:none;color:var(--dsw-alias-label-tertiary)}',
      // !important: DSH and skins enlarge text fields on narrow screens. The line
      // height must stay the same in both columns, or the numbers drift.
      '.dcp-gutter,.dcp-editor{font-family:var(--dsw-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace)!important;font-size:12px!important;line-height:18px!important}',
      '.dcp-editor{flex:1;min-width:0;box-sizing:border-box;margin:0;padding:10px 12px 10px 4px;border:0;outline:none;resize:none;overflow:auto;white-space:pre;background:transparent;color:inherit}',
      '.dcp-image{flex:1;display:grid;place-items:center;min-height:0;padding:12px;overflow:auto}',
      '.dcp-image img{max-width:100%;max-height:100%;border-radius:8px}',
      '.dcp-foot{display:flex;justify-content:space-between;gap:12px;padding:6px 12px;border-top:1px solid var(--dsw-alias-border-l1);font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.dcp-error{color:var(--dsw-alias-state-error-primary)}',
      '.dcp-message{margin:auto;padding:24px;text-align:center;color:var(--dsw-alias-label-secondary)}',
      // Settings card.
      '.dcp-settings-toggles{display:flex;flex-direction:column;gap:2px;padding:2px 0}',
      '.dcp-settings-row{display:flex;align-items:flex-start;gap:12px;padding:8px 2px}',
      '.dcp-settings-row-col{flex-direction:column;align-items:stretch;gap:6px;padding:10px 2px}',
      '.dcp-settings-row-text{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;cursor:pointer}',
      '.dcp-settings-row-label{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.dcp-settings-row-hint{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dcp-settings-row-switch{flex:none;margin-top:1px}',
      '.dcp-settings-segmented{align-self:flex-start;max-width:100%}',
      '.dcp-settings-dir{display:flex;align-items:flex-start;gap:8px;padding:2px 0}',
      '.dcp-settings-dir-field{flex:1;min-width:0}',
      '.dcp-settings-dir-action{flex:none}',
    ].join('\n');
    function injectStyles() {
      if (typeof document === 'undefined' || !document.head) return () => {};
      const tag = document.createElement('style');
      tag.dataset.plugin = 'dsh-clean-paste';
      tag.dataset.pluginCss = 'dsh-clean-paste/styles';
      tag.textContent = CSS;
      document.head.appendChild(tag);
      return () => { try { tag.remove(); } catch (e) { /* already gone */ } };
    }

    // ---------------- DOM helpers ----------------
    // The paste event target is the composer input itself or a text node inside it;
    // walk up so the check holds for both the Lexical contenteditable root and its children.
    const isComposerInput = (n) => {
      if (!n || !(n instanceof Node)) return false;
      let el = n.nodeType === 1 ? n : n.parentElement;
      while (el && el !== document.documentElement) {
        if (el.hasAttribute && el.hasAttribute('data-composer-input')) return true;
        if (el.classList && el.classList.contains('QV5bUW_input')) return true;
        if (el.isContentEditable === true && el.getAttribute('role') === 'textbox') return true;
        el = el.parentElement;
      }
      return false;
    };
    // Resolve the composer element for a paste event target: the target itself, or
    // the nearest composer ancestor (a paste target may be a text node or a child).
    function composerFromEvent(target) {
      let el = target ? (target.nodeType === 1 ? target : target.parentElement) : null;
      while (el && el !== document.documentElement) {
        if (isComposerInput(el)) return el;
        el = el.parentElement;
      }
      return null;
    }
    function sessionIdOf(node) {
      let el = node;
      for (let i = 0; el && i < 40; i++) {
        const s = el.getAttribute && (el.getAttribute('data-conversation-session') || el.getAttribute('data-sidebar-right-session'));
        if (s) return s;
        el = el.parentElement;
      }
      const region = node && node.closest && node.closest('[data-conversation-session], [data-sidebar-right-session]');
      return region ? (region.getAttribute('data-conversation-session') || region.getAttribute('data-sidebar-right-session')) : null;
    }

    // ---------------- drafts store (localStorage) ----------------
    // Two lists per session, both keyed by the bare id (surfaces disagree on the
    // `session-` prefix): the tiles in the composer, and the tiles whose mention
    // left it, so sending, undoing or restoring a draft can bring them back.
    const RETIRED_PREFIX = 'dcp:retired:';
    function readList(key) {
      try { const v = JSON.parse(localStorage.getItem(key)); return Array.isArray(v) ? v : null; } catch { return null; }
    }
    function writeList(key, list) {
      try { if (list.length) localStorage.setItem(key, JSON.stringify(list)); else localStorage.removeItem(key); } catch {}
    }
    function loadCards(sessionId) {
      const k = normSid(sessionId);
      return readList(LS_PREFIX + k) || readList(LS_PREFIX + 'session-' + k) || [];
    }
    let cardsVersion = 0;
    const cardsSubs = new Set();
    function persistCards(sessionId, cards) {
      const k = normSid(sessionId);
      writeList(LS_PREFIX + k, cards);
      try { localStorage.removeItem(LS_PREFIX + 'session-' + k); } catch {} // written by 0.1
      cardsVersion++;
      for (const f of cardsSubs) f();
    }
    const subCards = (fn) => { cardsSubs.add(fn); return () => cardsSubs.delete(fn); };
    const getCardsVersion = () => cardsVersion;

    // ---------------- single-owner draft (Task 1) ----------------
    // ONE owner per draft: the tile list (localStorage `dcp:cards:<sessionId>`),
    // the composer mentions and the staged files change together, through the
    // four operations below (plus the rename the viewer needs). No surface —
    // dock, viewer or paste guard — mutates tiles, mentions or files directly.
    const owner = {
      activeSid: '',
      controllers: new Map(),  // normSid -> { getDraft(), setDraft(text) | null }
      drafts: new Map(),       // normSid -> latest draft seen from the guard
      seen: new Map(),         // normSid -> Set of tile names whose mention was in the draft
      undoStacks: new Map(),   // normSid -> undo entry[] (in-memory; undo does not survive a reload)
      removed: new Map(),      // normSid -> [{ tile, content }], the last removed files
      addFiles: new Map(),     // normSid -> DSH's onAddFiles(files, dirs), published by the bar
      busy: 0,
    };
    const reconcileTimers = new Map(); // normSid -> timer

    const TILE_COPY = {
      en: {
        pasteLabel: 'Pasted text', keptOut: '~{n} tokens saved', insertInline: 'Insert as text',
        undo: 'Undo remove', secretWarning: 'Possible password or key in {name}',
        open: 'Open {name}', remove: 'Remove {name}', panelTitle: 'Pasted file',
        copyMention: 'Copy mention', copied: 'Copied', removeFile: 'Remove', renameLabel: 'File name',
        saved: 'Saved', savesAutomatically: 'Changes save automatically', loading: 'Loading…',
        lineTotal: '{n} lines', tokenTotal: '~{n} tokens',
        gone: 'This file is no longer in the message box. Sent files stay in the workspace.',
        tooLarge: 'That paste is over the size limit, so it was inserted as text.',
        stageFailed: 'The paste could not be saved as a file, so it was inserted as text.',
        imageFailed: 'The image could not be saved as a file.',
        imageBlocked: 'This model cannot view images.', imageSave: 'Save as file',
        imageAsFile: 'This model cannot view images, so the image was saved as a file.',
        mascotSaved: '{n} tokens saved! That was a big one',
        mascotHat: 'Paper hat', mascotClip: 'Paper clip', mascotCookie: 'Fortune cookie', mascotFile: 'File it away',
      },
      zh: {
        pasteLabel: '粘贴的文本', keptOut: '约省 {n} 个 token', insertInline: '改为插入文本',
        undo: '撤销移除', secretWarning: '{name} 可能含有密码或密钥',
        open: '打开 {name}', remove: '移除 {name}', panelTitle: '粘贴的文件',
        copyMention: '复制引用', copied: '已复制', removeFile: '移除', renameLabel: '文件名',
        saved: '已保存', savesAutomatically: '更改会自动保存', loading: '加载中…',
        lineTotal: '{n} 行', tokenTotal: '约 {n} 个 token',
        gone: '该文件已不在输入框中。已发送的文件仍保留在工作区。',
        tooLarge: '粘贴超出大小限制，已作为文本插入。',
        stageFailed: '无法将粘贴保存为文件，已作为文本插入。',
        imageFailed: '无法将图片保存为文件。',
        imageBlocked: '当前模型无法查看图片。', imageSave: '存为文件',
        imageAsFile: '当前模型无法查看图片，图片已保存为文件。',
        mascotSaved: '省下 {n} 个 token！这段可真长',
        mascotHat: '纸帽子', mascotClip: '回形针', mascotCookie: '幸运饼干', mascotFile: '归档',
      },
      ja: {
        pasteLabel: '貼り付けたテキスト', keptOut: '約 {n} トークン節約', insertInline: 'テキストとして挿入',
        undo: '削除を取り消す', secretWarning: '{name} にパスワードやキーが含まれている可能性があります',
        open: '{name} を開く', remove: '{name} を削除', panelTitle: '貼り付けたファイル',
        copyMention: 'メンションをコピー', copied: 'コピーしました', removeFile: '削除', renameLabel: 'ファイル名',
        saved: '保存しました', savesAutomatically: '変更は自動で保存されます', loading: '読み込み中…',
        lineTotal: '{n} 行', tokenTotal: '約 {n} トークン',
        gone: 'このファイルはもう入力欄にありません。送信済みのファイルはワークスペースに残ります。',
        tooLarge: '貼り付けた内容がサイズの上限を超えているため、テキストとして挿入しました。',
        stageFailed: '貼り付けた内容をファイルに保存できなかったため、テキストとして挿入しました。',
        imageFailed: '画像をファイルに保存できませんでした。',
        imageBlocked: 'このモデルは画像を認識できません。', imageSave: 'ファイルとして保存',
        imageAsFile: 'このモデルは画像を認識できないため、画像をファイルとして保存しました。',
        mascotSaved: '{n} トークン節約！大きな貼り付けでしたね',
        mascotHat: '紙の帽子', mascotClip: 'クリップ', mascotCookie: 'フォーチュンクッキー', mascotFile: 'ファイルにしまう',
      },
      es: {
        pasteLabel: 'Texto pegado', keptOut: '~{n} tokens ahorrados', insertInline: 'Insertar como texto',
        undo: 'Deshacer eliminación', secretWarning: 'Posible contraseña o clave en {name}',
        open: 'Abrir {name}', remove: 'Quitar {name}', panelTitle: 'Archivo pegado',
        copyMention: 'Copiar mención', copied: 'Copiado', removeFile: 'Quitar', renameLabel: 'Nombre del archivo',
        saved: 'Guardado', savesAutomatically: 'Se guarda automáticamente', loading: 'Cargando…',
        lineTotal: '{n} líneas', tokenTotal: '~{n} tokens',
        gone: 'Este archivo ya no está en el cuadro de mensaje. Los archivos enviados permanecen en el espacio de trabajo.',
        tooLarge: 'Lo pegado supera el tamaño máximo, así que se insertó como texto.',
        stageFailed: 'No se pudo guardar lo pegado como archivo, así que se insertó como texto.',
        imageFailed: 'No se pudo guardar la imagen como archivo.',
        imageBlocked: 'Este modelo no puede ver imágenes.', imageSave: 'Guardar como archivo',
        imageAsFile: 'Este modelo no puede ver imágenes, así que la imagen se guardó como archivo.',
        mascotSaved: '¡{n} tokens ahorrados! Era un texto enorme',
        mascotHat: 'Gorro de papel', mascotClip: 'Clip', mascotCookie: 'Galleta de la fortuna', mascotFile: 'Archivar',
      },
      fr: {
        pasteLabel: 'Texte collé', keptOut: '~{n} tokens économisés', insertInline: 'Insérer comme texte',
        undo: 'Annuler le retrait', secretWarning: 'Mot de passe ou clé possible dans {name}',
        open: 'Ouvrir {name}', remove: 'Retirer {name}', panelTitle: 'Fichier collé',
        copyMention: 'Copier la mention', copied: 'Copié', removeFile: 'Retirer', renameLabel: 'Nom du fichier',
        saved: 'Enregistré', savesAutomatically: 'Enregistrement automatique', loading: 'Chargement…',
        lineTotal: '{n} lignes', tokenTotal: '~{n} tokens',
        gone: 'Ce fichier n’est plus dans la zone de message. Les fichiers envoyés restent dans l’espace de travail.',
        tooLarge: 'Le contenu collé dépasse la taille maximale, il a donc été inséré comme texte.',
        stageFailed: 'Le contenu collé n’a pas pu être enregistré dans un fichier, il a donc été inséré comme texte.',
        imageFailed: 'L’image n’a pas pu être enregistrée dans un fichier.',
        imageBlocked: 'Ce modèle ne peut pas voir les images.', imageSave: 'Enregistrer dans un fichier',
        imageAsFile: 'Ce modèle ne peut pas voir les images, l’image a donc été enregistrée dans un fichier.',
        mascotSaved: '{n} tokens économisés ! C’était un gros morceau',
        mascotHat: 'Chapeau en papier', mascotClip: 'Trombone', mascotCookie: 'Biscuit chinois', mascotFile: 'Classer',
      },
      de: {
        pasteLabel: 'Eingefügter Text', keptOut: '~{n} Token gespart', insertInline: 'Als Text einfügen',
        undo: 'Entfernen rückgängig machen', secretWarning: 'Mögliches Passwort oder möglicher Schlüssel in {name}',
        open: '{name} öffnen', remove: '{name} entfernen', panelTitle: 'Eingefügte Datei',
        copyMention: 'Erwähnung kopieren', copied: 'Kopiert', removeFile: 'Entfernen', renameLabel: 'Dateiname',
        saved: 'Gespeichert', savesAutomatically: 'Wird automatisch gespeichert', loading: 'Wird geladen…',
        lineTotal: '{n} Zeilen', tokenTotal: '~{n} Token',
        gone: 'Diese Datei ist nicht mehr im Nachrichtenfeld. Gesendete Dateien bleiben im Arbeitsbereich.',
        tooLarge: 'Der Inhalt überschreitet die Größengrenze und wurde deshalb als Text eingefügt.',
        stageFailed: 'Der Inhalt konnte nicht als Datei gespeichert werden und wurde deshalb als Text eingefügt.',
        imageFailed: 'Das Bild konnte nicht als Datei gespeichert werden.',
        imageBlocked: 'Dieses Modell kann keine Bilder ansehen.', imageSave: 'Als Datei speichern',
        imageAsFile: 'Dieses Modell kann keine Bilder ansehen, deshalb wurde das Bild als Datei gespeichert.',
        mascotSaved: '{n} Token gespart! Das war ein großer Text',
        mascotHat: 'Papierhut', mascotClip: 'Büroklammer', mascotCookie: 'Glückskeks', mascotFile: 'Ablegen',
      },
      ru: {
        pasteLabel: 'Вставленный текст', keptOut: 'Сэкономлено токенов: ~{n}', insertInline: 'Вставить как текст',
        undo: 'Отменить удаление', secretWarning: 'Возможно, в {name} есть пароль или ключ',
        open: 'Открыть {name}', remove: 'Убрать {name}', panelTitle: 'Вставленный файл',
        copyMention: 'Копировать упоминание', copied: 'Скопировано', removeFile: 'Убрать', renameLabel: 'Имя файла',
        saved: 'Сохранено', savesAutomatically: 'Сохраняется автоматически', loading: 'Загрузка…',
        lineTotal: 'Строк: {n}', tokenTotal: 'Токенов: ~{n}',
        gone: 'Этого файла больше нет в поле сообщения. Отправленные файлы остаются в рабочей области.',
        tooLarge: 'Вставка превышает предельный размер, поэтому добавлена как текст.',
        stageFailed: 'Не удалось сохранить вставку в файл, поэтому она добавлена как текст.',
        imageFailed: 'Не удалось сохранить изображение в файл.',
        imageBlocked: 'Эта модель не видит изображения.', imageSave: 'Сохранить как файл',
        imageAsFile: 'Эта модель не видит изображения, поэтому изображение сохранено как файл.',
        mascotSaved: 'Сэкономлено токенов: {n}! Большой был текст',
        mascotHat: 'Бумажная шляпа', mascotClip: 'Скрепка', mascotCookie: 'Печенье с предсказанием', mascotFile: 'Убрать в папку',
      },
      pt: {
        pasteLabel: 'Texto colado', keptOut: '~{n} tokens economizados', insertInline: 'Inserir como texto',
        undo: 'Desfazer remoção', secretWarning: 'Possível senha ou chave em {name}',
        open: 'Abrir {name}', remove: 'Remover {name}', panelTitle: 'Arquivo colado',
        copyMention: 'Copiar menção', copied: 'Copiado', removeFile: 'Remover', renameLabel: 'Nome do arquivo',
        saved: 'Salvo', savesAutomatically: 'Salvo automaticamente', loading: 'Carregando…',
        lineTotal: '{n} linhas', tokenTotal: '~{n} tokens',
        gone: 'Este arquivo não está mais na caixa de mensagem. Os arquivos enviados permanecem no espaço de trabalho.',
        tooLarge: 'O conteúdo colado passa do tamanho máximo, por isso foi inserido como texto.',
        stageFailed: 'Não foi possível salvar o conteúdo colado como arquivo, por isso ele foi inserido como texto.',
        imageFailed: 'Não foi possível salvar a imagem como arquivo.',
        imageBlocked: 'Este modelo não consegue ver imagens.', imageSave: 'Salvar como arquivo',
        imageAsFile: 'Este modelo não consegue ver imagens, por isso a imagem foi salva como arquivo.',
        mascotSaved: '{n} tokens economizados! Esse era grande',
        mascotHat: 'Chapéu de papel', mascotClip: 'Clipe', mascotCookie: 'Biscoito da sorte', mascotFile: 'Arquivar',
      },
    };
    const TILE_NS = 'dcp-tiles';
    /** Our own strings, following DSH's language; `props.t` belongs to DSH's bar. */
    function useCopy() {
      const locale = HOST_CTX && HOST_CTX.locale;
      const subscribe = useCallback((fn) => (locale && locale.subscribe ? locale.subscribe(fn) : () => {}), [locale]);
      useSyncExternalStore(subscribe, () => (locale && locale.getSnapshot ? locale.getSnapshot() : null));
      return copy;
    }
    function copy(key, vars) {
      let text = '';
      try { text = HOST_CTX.locale.bind(TILE_NS)(key); } catch {}
      if (!text || text === key) text = TILE_COPY.en[key] || key;
      return vars ? text.replace(/\{(\w+)\}/g, (_, name) => String(vars[name])) : text;
    }

    function ownerAttach(sid) { owner.activeSid = String(sid || ''); }
    function ownerRegister(sid, ctrl) {
      const k = normSid(sid);
      owner.controllers.set(k, ctrl);
    }
    function ownerUnregister(sid) { owner.controllers.delete(normSid(sid)); }
    // Lookup falls back to the default controller (key ''): the hero composer
    // mounts guards whose slot props carry no session id, and the tiles there
    // are keyed by the DOM-derived id instead.
    function ownerController(sid) {
      const k = normSid(sid);
      return owner.controllers.get(k) || owner.controllers.get('') || null;
    }
    // The attachments seat is the only surface that receives the seat owner
    // prop onAddFiles, so it publishes it here and the paste guard (which
    // registers into conversation.input.left instead) can hand image files to
    // DSH's own pipeline through the same documented entry the host uses.
    function ownerPublishAddFiles(sid, onAddFiles) {
      const k = normSid(sid);
      if (typeof onAddFiles !== 'function') owner.addFiles.delete(k); else owner.addFiles.set(k, onAddFiles);
    }
    function ownerAddFilesFor(sid) {
      return owner.addFiles.get(normSid(sid)) || owner.addFiles.get('') || null;
    }
    function ownerSidOf() { return owner.activeSid; }
    function ownerDropTiles(sid, names) {
      const drop = new Set(names);
      persistCards(sid, loadCards(sid).filter((c) => !drop.has(c.name)));
    }
    // ---------------- sidebar panel ----------------
    // DSH's right sidebar opens a tab per address. better-sidebar replaces the
    // look of that same sidebar and hosts the same tabs, so one registration
    // serves both.
    const PANEL_TAB_ID = 'dsh-clean-paste-doc';
    const PANEL_ADDR = 'dsh-resource://dcp-doc';
    const panelAddress = (sid, name) => PANEL_ADDR + '/' + encodeURIComponent(normSid(sid)) + '/' + encodeURIComponent(name);
    function parsePanelAddress(address) {
      const parts = String(address || '').split('/');
      try { return { name: decodeURIComponent(parts.pop() || ''), sid: decodeURIComponent(parts.pop() || '') }; } catch { return { name: '', sid: '' }; }
    }
    function openPanel(tile, sid) {
      try {
        HOST_CTX.get('sidebarRight').openResource(panelAddress(sid, tile.name), { params: { name: tile.name, sid: normSid(sid) } });
      } catch (e) { console.warn('[dsh-clean-paste] could not open the sidebar: ' + (e && e.message)); }
    }
    function registerPanel(ctx, cleanups) {
      let done = false;
      const register = () => {
        const tabs = ctx.get('sidebarRightTabs');
        if (done || !tabs) return;
        done = true;
        reapplySafe('panelTabs', () => tabs.register({
          id: PANEL_TAB_ID, kind: 'dcp-doc', patterns: [PANEL_ADDR + '/**'], canOpen: () => true,
          title: (address) => parsePanelAddress(address).name || copy('panelTitle'), keepMounted: false,
        }), cleanups);
        ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({ name: 'sidebar.right.pane.tab', key: PANEL_TAB_ID }, DcpPanel));
      };
      register();
      // Not in `inject`: the plugin must also load where there is no sidebar.
      if (!done) { try { ctx.inject(['sidebarRightTabs'], register); } catch {} }
    }

    // Undo entries expire, so the undo link never outlives the mistake it undoes.
    const UNDO_TTL_MS = 30000;
    function pushUndo(sid, entry) {
      const k = normSid(sid);
      const st = owner.undoStacks.get(k) || [];
      st.push(entry);
      owner.undoStacks.set(k, st);
      entry.undoTimer = setTimeout(() => {
        const cur = owner.undoStacks.get(k);
        if (!cur) return;
        const i = cur.indexOf(entry);
        if (i === -1) return; // popped by undo already
        cur.splice(i, 1);
        if (!cur.length) owner.undoStacks.delete(k);
        cardsVersion++;
        for (const f of cardsSubs) f();
      }, UNDO_TTL_MS);
    }
    function undoDepth(sid) { const st = owner.undoStacks.get(normSid(sid)); return st ? st.length : 0; }

    // ---- draft access -------------------------------------------------
    // The guard (conversation.input.left) registers the live draft access per
    // session. One setDraft per operation: batched, never per tile.
    function setDraftText(sid, text) {
      const ctrl = ownerController(sid);
      if (ctrl && typeof ctrl.setDraft === 'function') { ctrl.setDraft(text); return true; }
      return false;
    }
    function getDraftText(sid) {
      const ctrl = ownerController(sid);
      if (ctrl && typeof ctrl.getDraft === 'function') return String(ctrl.getDraft() || '');
      return null;
    }
    // Insert text at the caret through the official draft API (mirrors
    // insertDraftText) or fall back to the DOM path when no controller exists.
    function insertAtCaretOrDom(sid, text) {
      const ctrl = ownerController(sid);
      const composerEl = findComposerEl(sid);
      if (ctrl && typeof ctrl.setDraft === 'function') {
        insertAtComposer(composerEl, ctrl.setDraft, getDraftText(sid) || '', text);
        return;
      }
      insertIntoComposer(text, composerEl);
    }

    // ---- file content capture / re-stage ------------------------------
    async function captureContent(sid, tile) {
      try {
        const r = await readBack(sid, tile.name);
        if (typeof r.imageBase64 === 'string') return { dataBase64: r.imageBase64, mime: r.mime || tile.mime || 'image/png' };
        return { text: r.text || '' };
      } catch { return null; }
    }
    async function restageContent(sid, tile, content) {
      if (!content) return null;
      try {
        if (typeof content.text === 'string') {
          // Another paste may have taken the name since: without `overwrite` the
          // host picks a free one. Only an emptied file needs it, to be saved at all.
          const r = await api('POST', '/save', { sessionId: sid, text: content.text, name: tile.name, overwrite: content.text === '' });
          if (!r.ok) return null;
          return {
            name: r.filename, rel: r.rel, bytes: r.bytes, lines: r.lines,
            mime: tile.mime || 'text/plain', secret: !!tile.secret, preview: tile.preview || '',
            kind: TILE_KINDS.paste, tokens: estimateTokens(content.text),
          };
        }
        if (typeof content.dataBase64 === 'string') {
          const r = await api('POST', '/save-image', { sessionId: sid, name: tile.name, mime: content.mime || 'image/png', dataBase64: content.dataBase64 });
          if (!r.ok) return null;
          return { name: r.filename, rel: r.rel, bytes: r.bytes, lines: 0, mime: content.mime || 'image/png', secret: false, kind: TILE_KINDS.image };
        }
      } catch {}
      return null;
    }

    // Ctrl+Z in the editor (or retyping the last letter) can bring back a mention
    // whose file is gone. The last removed files stay in memory for that, longer
    // than the undo link is shown.
    const REMOVED_MAX = 20;
    function rememberRemoved(sid, tile, content) {
      if (!content) return;
      const k = normSid(sid);
      const list = (owner.removed.get(k) || []).filter((e) => e.tile.name !== tile.name);
      owner.removed.set(k, list.concat({ tile, content }).slice(-REMOVED_MAX));
    }
    function forgetRemoved(sid, name) {
      const k = normSid(sid);
      owner.removed.set(k, (owner.removed.get(k) || []).filter((e) => e.tile.name !== name));
      const undo = (owner.undoStacks.get(k) || []).filter((e) => e.tile.name !== name || (clearTimeout(e.undoTimer), false));
      if (undo.length) owner.undoStacks.set(k, undo); else owner.undoStacks.delete(k);
    }
    async function restoreMentioned(sid, entry) {
      owner.busy++;
      const k = normSid(sid);
      owner.removed.set(k, (owner.removed.get(k) || []).filter((e) => e !== entry)); // one try
      try {
        const rec = await restageContent(sid, entry.tile, entry.content);
        if (!rec) return;
        if (rec.name !== entry.tile.name) { await removeFile(sid, rec.name); return; } // the name belongs to a newer file
        forgetRemoved(sid, rec.name);
        const cards = loadCards(sid);
        if (!cards.some((c) => c.name === rec.name)) persistCards(sid, cards.concat(rec));
      } finally { owner.busy--; }
      ownerNoteDraft(sid, getDraftText(sid));
    }

    // ---- the four owner operations ------------------------------------
    // remove: drop tile + drop its mention + delete the staged file (unless
    // kept) + push an undo entry.
    async function ownerRemove(tile, opts) {
      if (!tile) return;
      const sid = (opts && opts.sid) || ownerSidOf();
      const deleteFile = !(opts && opts.deleteFile === false);
      owner.busy++;
      try {
        const kind = tileKindOf(tile);
        const content = deleteFile ? await captureContent(sid, tile) : null;
        const draft = getDraftText(sid);
        if (draft !== null) {
          const res = removeMentionFromText(draft, mentionFor(tile.rel), loadCards(sid));
          if (res.found) setDraftText(sid, res.text);
        }
        if (deleteFile) { rememberRemoved(sid, tile, content); await removeFile(sid, tile.name); }
        ownerDropTiles(sid, [tile.name]);
        pushUndo(sid, { type: 'remove', tile: Object.assign({}, tile, { kind }), content, mention: mentionFor(tile.rel) });
      } finally { owner.busy--; }
    }

    // undo: pop the newest entry and restore tile + mention + file. A 'clear'
    // entry restores its whole batch in order.
    async function ownerUndo() {
      const sid = ownerSidOf();
      const k = normSid(sid);
      const st = owner.undoStacks.get(k);
      if (!st || !st.length) return;
      owner.busy++;
      try {
        const entry = st.pop();
        if (entry && entry.undoTimer) clearTimeout(entry.undoTimer);
        if (!st.length) owner.undoStacks.delete(k);
        const items = entry.type === 'clear' && Array.isArray(entry.items) ? entry.items : [entry];
        const cards = loadCards(sid);
        const mentions = [];
        for (const it of items) {
          let rec = it.content ? await restageContent(sid, it.tile, it.content) : null;
          if (!rec) rec = Object.assign({}, it.tile); // content unavailable: restore the tile record as-is
          if (!cards.some((c) => c.name === rec.name)) cards.push(rec);
          owner.removed.set(k, (owner.removed.get(k) || []).filter((e) => e.tile.name !== it.tile.name));
          // As in ownerAddTile, the space ends the mention. Without it the file
          // popup stays open and Enter picks from it instead of sending.
          mentions.push(mentionFor(rec.rel) + ' ');
        }
        persistCards(sid, cards);
        // One setDraft for the whole batch.
        const ctrl = ownerController(sid);
        if (ctrl && typeof ctrl.setDraft === 'function') {
          const base = getDraftText(sid) || '';
          const composerEl = findComposerEl(sid);
          const caretRaw = readComposerSelection(composerEl);
          const caret = caretRaw !== null && caretOffsetsAlign(composerEl, base) ? caretRaw : null;
          if (caret === null) {
            const next = base + (base === '' || base.endsWith('\n') ? '' : '\n') + mentions.join('\n');
            setDraftText(sid, next);
            restoreComposerCaret(composerEl, next);
          }
          else {
            const before = base.slice(0, caret.start);
            const after = base.slice(caret.end);
            const lead = before === '' || before.slice(-1) === '\n' ? '' : '\n';
            const tail = after === '' || after.slice(0, 1) === '\n' ? '' : '\n';
            const inserted = lead + mentions.join('\n') + tail;
            setDraftText(sid, before + inserted + after);
            restoreComposerCaret(composerEl, before + inserted);
          }
        } else {
          for (const m of mentions) insertIntoComposer(m, findComposerEl(sid));
        }
      } finally { owner.busy--; }
    }

    // clear: remove every tile, deleting each staged file, as ONE undo entry
    // so a single undo() restores the whole stack in order.
    // convert (pencil): tile + mention + file gone, original text present in
    // the composer AT THE PLACE the mention was — one setDraft, one caret
    // placement. Atomic and one-way: no undo entry.
    async function ownerConvert(tile, forSid) {
      if (!tile) return;
      const sid = forSid || ownerSidOf();
      owner.busy++;
      try {
        let text = typeof tile.text === 'string' ? tile.text : '';
        if (!text) { try { const r = await readBack(sid, tile.name); text = r.text || ''; } catch {} }
        const mention = mentionFor(tile.rel);
        const composerEl = findComposerEl(sid);
        const draft = getDraftText(sid);
        let beforeCaret = null;
        rememberRemoved(sid, tile, await captureContent(sid, tile));
        if (draft !== null) {
          const at = findMention(draft, mention, loadCards(sid));
          if (at >= 0) {
            // In place, keeping the blank after the mention: the words behind it
            // must not run into the last line. Any further copy goes.
            beforeCaret = draft.slice(0, at) + text;
            setDraftText(sid, beforeCaret + removeMentionFromText(draft.slice(at + mention.length), mention, loadCards(sid)).text);
          } else {
            insertAtComposer(composerEl, (ownerController(sid) || {}).setDraft, draft, text);
          }
        } else {
          insertIntoComposer(text, composerEl);
          if (SETTINGS.debug) console.warn('[dcp] convert without a draft controller; the mention stays in the draft');
        }
        if (beforeCaret !== null) restoreComposerCaret(composerEl, beforeCaret);
        await removeFile(sid, tile.name);
        ownerDropTiles(sid, [tile.name]);
      } finally { owner.busy--; }
    }

    // Rename the viewer needs: the tile, its file AND its mention move together
    // (fifth owner-routed operation; the four listed above stay the public set).
    async function ownerRenameTile(tile, newName, forSid) {
      if (!tile || !newName) return null;
      const sid = forSid || ownerSidOf();
      const tiles = loadCards(sid);
      const content = await captureContent(sid, tile);
      const r = await renameFile(sid, tile.name, newName); // throws on failure
      rememberRemoved(sid, tile, content);
      const updated = Object.assign({}, tile, { name: r.filename, rel: r.rel, kind: tileKindOf(Object.assign({}, tile, { name: r.filename })) });
      const draft = getDraftText(sid);
      if (draft !== null) {
        const oldM = mentionFor(tile.rel);
        const newM = mentionFor(r.rel);
        let next = '', rest = draft;
        for (let i; (i = findMention(rest, oldM, tiles)) >= 0; rest = rest.slice(i + oldM.length)) next += rest.slice(0, i) + newM;
        if (next) setDraftText(sid, next + rest);
      }
      const cards = loadCards(sid);
      persistCards(sid, cards.map((c) => (c.name === tile.name ? Object.assign({}, c, updated) : c)));
      return updated;
    }

    // ---- mention → tile reconciliation --------------------------------
    // The mention is what the model gets, so a tile only makes sense while its
    // mention is in the draft:
    //   - draft became empty  -> sent (or cleared): retire the tile, KEEP the file,
    //     because the sent message points at it;
    //   - mention deleted from a draft that still has text -> remove tile + file,
    //     with undo, exactly like the × button;
    //   - a retired mention shows up again (undo, failed send) -> tile returns.
    // An emptied draft is handled at once: waiting would let the first letters of
    // the next message look like "the user deleted the mention" and delete a file
    // that was just sent.
    const hasMention = (draft, tile, tiles) => findMention(draft, mentionFor(tile.rel), tiles) !== -1;
    function retireTiles(sid, tiles) {
      if (!tiles.length) return;
      const key = RETIRED_PREFIX + normSid(sid);
      const names = new Set(tiles.map((t) => t.name));
      writeList(key, (readList(key) || []).filter((t) => !names.has(t.name)).concat(tiles).slice(-20));
      ownerDropTiles(sid, names);
    }
    function ownerNoteDraft(sid, draft) {
      const k = normSid(sid);
      const cur = String(draft || '');
      const first = !owner.drafts.has(k);
      owner.drafts.set(k, cur);
      const seen = owner.seen.get(k) || new Set();
      owner.seen.set(k, seen);
      const tiles = loadCards(sid);
      if (!cur.trim()) {
        if (owner.busy === 0) retireTiles(sid, tiles.filter((t) => seen.has(t.name)));
        seen.clear();
      } else {
        for (const t of tiles) if (hasMention(cur, t, tiles)) seen.add(t.name);
        const key = RETIRED_PREFIX + k;
        const retired = readList(key) || [];
        const back = retired.filter((t) => hasMention(cur, t, tiles));
        if (back.length) {
          writeList(key, retired.filter((t) => back.indexOf(t) === -1));
          for (const t of back) seen.add(t.name);
          persistCards(sid, tiles.concat(back.filter((t) => !tiles.some((c) => c.name === t.name))));
        }
        if (owner.busy === 0) {
          const now = loadCards(sid);
          const gone = (owner.removed.get(k) || []).find((e) => !now.some((c) => c.name === e.tile.name) && hasMention(cur, e.tile, now));
          if (gone) restoreMentioned(k, gone);
        }
      }
      // After a reload the host restores the draft asynchronously: give it time
      // before calling a tile without a mention stale.
      scheduleReconcile(k, first ? 2500 : 400);
    }
    function scheduleReconcile(k, delay) {
      clearTimeout(reconcileTimers.get(k));
      reconcileTimers.set(k, setTimeout(() => { reconcileTimers.delete(k); runReconcile(k); }, delay));
    }
    async function runReconcile(k) {
      if (owner.busy > 0) { scheduleReconcile(k, 400); return; }
      const cur = owner.drafts.get(k) || '';
      const seen = owner.seen.get(k) || new Set();
      const missing = loadCards(k).filter((t, i, tiles) => !hasMention(cur, t, tiles));
      if (cur.trim()) {
        for (const t of missing.filter((m) => seen.has(m.name))) {
          seen.delete(t.name);
          await ownerRemove(t, { sid: k, deleteFile: true });
        }
      }
      retireTiles(k, missing.filter((t) => !seen.has(t.name) && loadCards(k).some((c) => c.name === t.name)));
    }

    // The paste path commits through the owner too: mention insert + tile push
    // in one step. The draft base is read LIVE from the controller, not from
    // ctxOpts.draft: rapid consecutive pastes each capture the event-time
    // draft, which is stale by the time staging finishes — splicing onto it
    // would clobber the mention an earlier paste already inserted, and the
    // reconciliation tick would then drop THAT paste's tile and file.
    async function ownerAddTile(sid, record, ctxOpts) {
      const rec = Object.assign({ kind: tileKindOf(record) }, record);
      // The trailing space ends the mention: without it the file popup stays open,
      // Enter picks from it instead of sending, and typed text joins the path.
      const mention = mentionFor(rec.rel) + ' ';
      const live = getDraftText(sid);
      const base = typeof live === 'string' ? live
        : (ctxOpts && typeof ctxOpts.draft === 'string' ? ctxOpts.draft : '');
      owner.busy++; // no reconciliation between "tile added" and "mention visible"
      try {
        const cards = loadCards(sid);
        if (!cards.some((c) => c.name === rec.name)) cards.push(rec);
        persistCards(sid, cards);
        if (ctxOpts && typeof ctxOpts.setDraft === 'function') {
          insertAtComposer(ctxOpts.composerEl, ctxOpts.setDraft, base, mention);
        } else {
          insertAtCaretOrDom(sid, mention);
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      } finally { owner.busy--; }
    }

    // ---------------- notice store ----------------
    let _store = { notice: null };
    const _subs = new Set();
    function setStore(patch) { _store = Object.assign({}, _store, patch); for (const f of _subs) f(); }
    const subscribeStore = (fn) => { _subs.add(fn); return () => _subs.delete(fn); };
    const getStore = () => _store;
    // One-line status (spec: oversized pastes fall back inline WITH a notice).
    let _noticeTimer = null;
    function showNotice(sid, text) {
      setStore({ notice: { sid: normSid(sid), text } });
      if (_noticeTimer) clearTimeout(_noticeTimer);
      _noticeTimer = setTimeout(() => { _noticeTimer = null; setStore({ notice: null }); }, 6000);
    }
    function noticeFor(sid) {
      const n = getStore().notice;
      return n && (!sid || n.sid === normSid(sid)) ? n.text : null;
    }

    // ---------------- naming / secrets / stats ----------------
    const stripBom = (s) => s.replace(/^\uFEFF/, '');
    function detectSecrets(text) {
      const pats = [
        /\bsk-[A-Za-z0-9]{8,}\b/, /\bBearer\s+[A-Za-z0-9._\-]{8,}\b/, /\bAKIA[0-9A-Z]{16}\b/,
        /\bghp_[A-Za-z0-9]{8,}\b/, /\bgithub_pat_[A-Za-z0-9]{8,}\b/, /\bxox[bap]-[A-Za-z0-9\-]{8,}\b/,
        /\bAKF[A-Z0-9]{16}\b/, /\bAIza[0-9A-Za-z_\-]{20,}\b/,
        /-----BEGIN (?:RSA |EC |DSA |PGP )?PRIVATE KEY-----/i,
      ];
      let n = 0; for (const p of pats) if (p.test(text)) n++; return n;
    }
    function langExt(text) {
      const t = text.trim();
      if (/^[{[]/.test(t)) { try { JSON.parse(t); return 'json'; } catch {} }
      if (/^\s*(<\?xml|<!DOCTYPE)/i.test(t)) return /^<!DOCTYPE html/i.test(t) ? 'html' : 'xml';
      if (/^#include\s*[<"]/m.test(t)) return 'c';
      if (/^(def |class )\w+.*:\s*$/m.test(t) || /^from [\w.]+ import /m.test(t)) return 'py';
      if (/^\s*(interface|type) \w+[^\n]*[{=]/m.test(t) || /^\s*(export |const |let |function )[^\n]*: ?\w+[^\n]*[={]/m.test(t)) return 'ts';
      if (/^(import .* from ['"]|export |const \w+ = |function \w+\()/m.test(t)) return 'js';
      if (/^\s*(SELECT\b[\s\S]*\bFROM\b|CREATE\s+(TABLE|VIEW|INDEX)\b|INSERT\s+INTO\b)/i.test(t)) return 'sql';
      if (/^#{1,3} \S/m.test(t) && /^([-*] |#{2,3} |```|\|.+\|)/m.test(t)) return 'md';
      return null;
    }
    // The title on the first line, else the error class, else the language.
    function smartName(text) {
      const t = stripBom(text).trimStart();
      const ext = langExt(t);
      const heading = ext === null || ext === 'md' ? t.match(/^#\s+(.+)/) : null;
      if (heading) {
        const name = heading[1].trim().replace(/[\\/:*?"<>|@#]/g, '-').replace(/\s+/g, '-').slice(0, 48).replace(/^[-.]+|[-.]+$/g, '');
        if (name) return name + '.md';
      }
      const err = ext === null ? t.match(/\b([A-Z][A-Za-z0-9]*(?:Error|Exception))\b:/) : null;
      if (err) return err[1] + '.log';
      return pasteName(ext || (isLog(t) ? 'log' : 'txt'));
    }
    // paste-1224-0643.log: short enough to read on a tile; the host adds -2, -3.
    function pasteName(ext, prefix) {
      const d = new Date(), two = (n) => String(n).padStart(2, '0');
      return (prefix || 'paste') + '-' + two(d.getMonth() + 1) + two(d.getDate()) + '-' + two(d.getHours()) + two(d.getMinutes()) + '.' + ext;
    }
    // Most of the first lines start with a time or carry a log level.
    function isLog(t) {
      const lines = t.split('\n', 20).filter((l) => l.trim());
      const hits = lines.filter((l) => /^\W*(\d{4}-\d\d-\d\d|\d\d:\d\d:\d\d|[A-Z][a-z]{2} +\d+ \d\d:)/.test(l) || /\b(TRACE|DEBUG|INFO|WARN(ING)?|ERROR|FATAL)\b/.test(l));
      return lines.length > 4 && hits.length > lines.length / 2;
    }
    // Same estimate as context.js on the host.
    function estimateTokens(s) {
      let q = 0;
      for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); q += c < 128 ? 1 : c >= 0x2e80 ? 4 : 2; }
      return Math.ceil(q / 4);
    }
    const fmtTokens = (n) => (n < 1000 ? String(n) : (n / 1000).toFixed(n < 10000 ? 1 : 0) + 'K');
    function lineCount(s) { if (!s) return 0; let n = 1; for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++; return n; }
    function fmtBytes(n) { if (n < 1024) return n + ' B'; if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'; return (n / 1024 / 1024).toFixed(2) + ' MB'; }

    // ---------------- mention form (Phase 1c) ----------------
    function mentionFor(rel) {
      const path = String(rel || '').replace(/\\/g, '/');
      if (/\s/.test(path)) return '@"' + path + '"';
      return '@' + path;
    }

    // ---------------- rail-tile vocabulary (Task 1) ----------------
    const TILE_KINDS = { paste: 'paste', image: 'image', file: 'file' };
    // The DOM attribute data-conversation-session carries `session-<uuid>` while
    // the slot props carry the bare id (NOTES 1h); normalize so the owner can
    // match controllers, tiles and drafts across surfaces.
    const normSid = (s) => String(s || '').replace(/^session-/, '');
    function tileKindOf(rec) {
      if (rec && rec.kind && TILE_KINDS[rec.kind]) return rec.kind;
      return rec && String(rec.mime || '').indexOf('image/') === 0 ? TILE_KINDS.image : TILE_KINDS.paste;
    }
    // The composer element for a session: the slot props are not guaranteed on
    // every surface, so resolve by the region attribute and fall back to the
    // only composer on the page.
    function findComposerEl(sid) {
      try {
        const els = Array.prototype.slice.call(document.querySelectorAll('[data-composer-input], .QV5bUW_input'));
        if (!els.length) return null;
        if (sid) {
          const k = normSid(sid);
          const hit = els.find((el) => normSid(sessionIdOf(el)) === k);
          if (hit) return hit;
        }
        return els[0];
      } catch { return null; }
    }
    // Remove EVERY occurrence of a mention from draft text. The removal also
    // swallows one adjacent space/newline per occurrence so the draft does not
    // grow a double space where the mention stood. Returns {text, found, pos}
    // where `pos` is the index the FIRST occurrence started at — convert
    // re-inserts its text there. Every copy goes: a tile owns exactly one
    // mention, but the user may type a duplicate by hand, and dropping the
    // tile has to take all copies of its mention with it.
    // `a.log` is also the start of `a.log.txt`: a longer mention of another card
    // is not a copy of this one.
    function findMention(text, mention, tiles) {
      const longer = (tiles || []).map((c) => mentionFor(c.rel)).filter((m) => m !== mention && m.startsWith(mention));
      let i = text.indexOf(mention);
      while (i >= 0 && longer.some((m) => text.startsWith(m, i))) i = text.indexOf(mention, i + 1);
      return i;
    }
    function removeMentionFromText(text, mention, tiles) {
      const src = String(text || '');
      if (!mention) return { text: src, found: false, pos: -1 };
      let cur = src;
      let pos = -1;
      let idx = findMention(cur, mention, tiles);
      let guard = 0;
      while (idx >= 0 && guard++ < 1000) {
        let start = idx;
        let end = idx + mention.length;
        const right = cur.charAt(end);
        const left = cur.charAt(idx - 1);
        if (right === ' ' || right === '\n') end += 1;
        else if (left === ' ' || left === '\n') start -= 1;
        // It had the line to itself: the emptied line goes too.
        if (right === ' ' && cur.charAt(end) === '\n' && (idx === 0 || left === '\n')) end += 1;
        if (pos < 0) pos = start;
        cur = cur.slice(0, start) + cur.slice(end);
        idx = findMention(cur, mention, tiles);
      }
      return { text: cur, found: pos >= 0, pos };
    }

    // ---------------- HTTP to host ----------------
    // The workspace root the CLIENT knows about. The host resolves a session id to
    // its workspace, but the new-session composer has no session yet, so every
    // request also reports the client's active workspace — the `workspaces`
    // service store (ui-workspace): getSnapshot() -> { currentId, entries:
    // [{ workspace: { id, path, kind, label }, active }] }.
    let HOST_CTX = null;
    function currentWorkspaceRoot() {
      try {
        const svc = HOST_CTX && typeof HOST_CTX.get === 'function' ? HOST_CTX.get('workspaces') : null;
        const list = svc && svc.list;
        const snap = list && typeof list.getSnapshot === 'function' ? list.getSnapshot() : null;
        const entries = snap && Array.isArray(snap.entries) ? snap.entries : [];
        const hit = entries.find((e) => e && e.active) || entries[0];
        const p = hit && hit.workspace && typeof hit.workspace.path === 'string' ? hit.workspace.path : '';
        return String(p || '').replace(/[\\/]+$/, '');
      } catch {
        return '';
      }
    }

    async function api(method, path, body) {
      const workspace = currentWorkspaceRoot();
      let url = API + path;
      let payload = body;
      if (workspace) {
        if (method === 'GET') url += (url.indexOf('?') >= 0 ? '&' : '?') + 'workspace=' + encodeURIComponent(workspace);
        else payload = Object.assign({}, body || {}, { workspace });
      }
      const res = await fetch(url, {
        method, credentials: 'same-origin',
        headers: payload ? { 'Content-Type': 'application/json' } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      if (!res.ok) throw new Error('dsh-clean-paste http ' + res.status);
      return res.json();
    }
    const inFlight = new Map();
    function track(name, promise) { inFlight.set(name, promise); promise.catch(() => {}).then(() => inFlight.delete(name)); return promise; }
    async function stageText(sessionId, text, name) {
      const p = api('POST', '/save', { sessionId, text, name }).then((r) => { if (!r.ok) throw new Error('save failed: ' + (r.error || '')); return r; });
      return track(name, p);
    }
    async function stageImage(sessionId, name, mime, dataBase64) {
      const p = api('POST', '/save-image', { sessionId, name, mime, dataBase64 }).then((r) => { if (!r.ok) throw new Error('save-image failed: ' + (r.error || '')); return r; });
      return track(name, p);
    }
    async function removeFile(sessionId, name) {
      const p = inFlight.get(name);
      if (p) { try { await p; } catch {} }
      try { await api('POST', '/delete', { session: sessionId, name }); } catch {}
    }
    async function readBack(sessionId, name) {
      const r = await api('GET', '/read?session=' + encodeURIComponent(sessionId) + '&name=' + encodeURIComponent(name));
      if (!r.ok) throw new Error('read failed: ' + (r.error || ''));
      return r;
    }
    async function renameFile(sessionId, name, newName) {
      const r = await api('POST', '/rename', { session: sessionId, name, newName });
      if (!r.ok) throw new Error('rename failed: ' + (r.error || ''));
      return r;
    }
    // The viewer's autosave writes the file it already stages: `overwrite` keeps
    // the host from resolving a fresh collision name (-2, -3, …) on every edit.
    function saveText(sessionId, name, text) {
      return api('POST', '/save', { sessionId, text, name, overwrite: true }).then((r) => { if (!r.ok) throw new Error('save failed: ' + (r.error || '')); return r; });
    }

    // ---------------- composer insertion ----------------
    function composerInputEl() { return document.querySelector('[data-composer-input], .QV5bUW_input'); }
    function insertIntoComposer(text, composerEl) {
      const inp = (composerEl && composerEl.isContentEditable) ? composerEl : composerInputEl();
      if (inp && inp.isContentEditable) {
        try { if (document.execCommand('insertText', false, text)) return; } catch {}
        try {
          inp.focus();
          const sel = window.getSelection();
          if (sel && sel.rangeCount) { const r = sel.getRangeAt(0); r.deleteContents(); r.insertNode(document.createTextNode(text)); r.collapse(false); }
        } catch {}
      }
    }

    // Normalize any pasted image to PNG through an offscreen canvas.
    function blobToPngBlob(blob) {
      return new Promise((resolve, reject) => {
        if (typeof createImageBitmap !== 'function') { reject(new Error('createImageBitmap unavailable')); return; }
        createImageBitmap(blob).then((bmp) => {
          const canvas = document.createElement('canvas');
          canvas.width = bmp.width; canvas.height = bmp.height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(bmp, 0, 0);
          canvas.toBlob((out) => (out ? resolve(out) : reject(new Error('toBlob failed'))), 'image/png');
        }).catch(reject);
      });
    }

    // ---------------- attachment bar ----------------
    // DSH's bar is a `single` slot: one component draws the whole row. This one
    // takes the slot (priority -1) and hands DSH's own component a longer list:
    // the user's attachments plus one file entry per staged paste. Everything a
    // user sees or a skin restyles in that row is therefore the original.
    const BAR_SLOT = 'conversation.input.attachments';
    const OWN_ID = 'dcp:';
    function hostBar() {
      try { return HOST_CTX.slots.entries(BAR_SLOT).find((e) => e.component !== DcpBar) || null; } catch { return null; }
    }
    function DcpBar(props) {
      const t = useCopy();
      const rootRef = useRef(null);
      useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);
      useSyncExternalStore(subscribeStore, getStore, getStore);
      const [domSid, setDomSid] = useState('');
      const sid = normSid(props.sessionId || domSid);
      useLayoutEffect(() => { if (!props.sessionId) setDomSid(sessionIdOf(rootRef.current) || ''); }, [props.sessionId]);

      const entry = hostBar();
      const injected = useMemo(() => {
        try { return entry && entry.inject ? entry.inject() : {}; } catch { return {}; }
      }, [entry]);
      const hostAttachments = Array.isArray(props.attachments) ? props.attachments : [];
      const tiles = loadCards(sid);
      const signature = tiles.map((c) => c.name + c.bytes).join('|');
      const attachments = useMemo(() => hostAttachments.concat(tiles.map((c) => ({
        id: OWN_ID + c.name, kind: 'file', file: { name: c.name, size: c.bytes || 0, type: c.mime || 'text/plain' },
      }))), [props.attachments, signature]);
      const uploads = useMemo(() => {
        const all = Object.assign({}, props.uploads);
        for (const c of tiles) all[OWN_ID + c.name] = { status: 'ready' };
        return all;
      }, [props.uploads, signature]);
      const onRemoveAttachment = useCallback((id) => {
        const own = String(id).startsWith(OWN_ID) && loadCards(sid).find((c) => OWN_ID + c.name === id);
        if (own) ownerRemove(own, { sid }); else props.onRemoveAttachment(id);
      }, [sid, props.onRemoveAttachment]);

      // Lets the paste guard hand an image to DSH's own upload.
      useEffect(() => {
        ownerPublishAddFiles(sid, props.onAddFiles);
        return () => ownerPublishAddFiles(sid, null);
      }, [sid, props.onAddFiles]);

      // DSH's file card has no open action, so our cards get one. Their nodes are
      // found by the title DSH gives them; ours are the last with that title.
      useLayoutEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        for (const el of root.querySelectorAll('[data-dcp-open]')) {
          for (const a of ['data-dcp-open', 'role', 'tabindex', 'aria-label']) el.removeAttribute(a);
        }
        const titled = Array.from(root.querySelectorAll('[title]'));
        for (const c of tiles) {
          const el = titled.filter((n) => n.getAttribute('title') === c.name).pop();
          if (!el) continue;
          el.setAttribute('data-dcp-open', c.name);
          el.setAttribute('role', 'group');
          el.setAttribute('tabindex', '0');
          el.setAttribute('aria-label', t('open', { name: c.name }));
        }
      });
      const openFrom = (e) => {
        const card = e.target.closest('[data-dcp-open]');
        if (!card || (e.target !== card && e.target.closest('button'))) return;
        const tile = loadCards(sid).find((c) => c.name === card.getAttribute('data-dcp-open'));
        if (tile) { e.preventDefault(); openPanel(tile, sid); }
      };

      // Pasted images are routed before they get here. Images added with DSH's +
      // button or by dropping are not, and DSH refuses to send them to a model
      // that cannot view images. Offer the way out instead of leaving them stuck;
      // not automatic, because switching the model is just as valid. The check
      // repeats while images are present, to follow a model switch.
      const images = hostAttachments.filter((a) => a.kind === 'image');
      const hasImages = images.length > 0;
      const [blind, setBlind] = useState(false);
      useEffect(() => {
        if (!hasImages) { setBlind(false); return undefined; }
        let alive = true;
        const check = () => api('GET', '/vision?session=' + encodeURIComponent(sid)).then((r) => { if (alive) setBlind(r.image === false); }, () => {});
        check();
        const id = setInterval(check, 3000);
        return () => { alive = false; clearInterval(id); };
      }, [hasImages, sid]);
      const saveImages = async () => {
        for (const a of images) {
          try { await ownerAddTile(sid, await stageImageFile(a.file, sid)); props.onRemoveAttachment(a.id); } catch { showNotice(sid, copy('imageFailed')); return; }
        }
      };

      const Host = entry && entry.component;
      const tokens = tiles.reduce((n, c) => n + (c.tokens || 0), 0);
      const texts = tiles.filter((c) => tileKindOf(c) === 'paste');
      const secret = tiles.find((c) => c.secret);
      const undo = undoDepth(sid) > 0;
      const notice = noticeFor(sid);
      return h('div', {
        ref: rootRef, className: 'dcp-bar', onClick: openFrom,
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') openFrom(e); },
      },
        // Above the cards: Claude Style slides the input over the row's lower edge.
        tokens || secret || undo || notice || blind ? h('div', { className: 'dcp-status', role: 'status' },
          notice ? h('span', null, notice) : null,
          blind ? h('span', { className: 'dcp-status-warn' }, t('imageBlocked')) : null,
          blind ? h('button', { type: 'button', className: 'dcp-link', onClick: saveImages }, t('imageSave')) : null,
          tokens ? h('span', null, t('keptOut', { n: fmtTokens(tokens) })) : null,
          secret ? h('span', { className: 'dcp-status-warn' }, t('secretWarning', { name: secret.name })) : null,
          texts.length === 1 ? h('button', { type: 'button', className: 'dcp-link', onClick: () => ownerConvert(texts[0], sid) }, t('insertInline')) : null,
          undo ? h('button', { type: 'button', className: 'dcp-link', onClick: () => { ownerAttach(sid); ownerUndo(); } }, t('undo')) : null,
        ) : null,
        Host
          ? h(Host, Object.assign({}, props, injected, { attachments, uploads, onRemoveAttachment }))
          : tiles.length ? h('div', { className: 'dcp-plain' }, tiles.map((c) => h('span', { key: c.name, title: c.name }, c.name,
              h('button', { type: 'button', className: 'dcp-link', 'aria-label': t('remove', { name: c.name }), onClick: () => ownerRemove(c, { sid }) }, '×')))) : null,
      );
    }

    // ---------------- sidebar panel body ----------------
    function PanelButton(props) {
      const P = PRIMITIVES;
      return P && P.Button
        ? h(P.Button, { variant: 'ghost', size: 'sm', onClick: props.onClick }, props.children)
        : h('button', { type: 'button', className: 'dcp-link', onClick: props.onClick }, props.children);
    }
    function DcpPanel(props) {
      const t = useCopy();
      const info = (typeof props.useTabInfo === 'function' ? props.useTabInfo() : null) || {};
      const tab = info.tab || {};
      const params = (tab.navigation && tab.navigation.params) || {};
      const fromAddress = parsePanelAddress(tab.contentId);
      const sid = params.sid || fromAddress.sid;
      const opened = params.name || fromAddress.name;
      const [name, setName] = useState(opened); // follows a rename; the tab keeps its address
      useEffect(() => { setName(opened); }, [opened]);
      useSyncExternalStore(subCards, getCardsVersion, getCardsVersion);
      const tile = loadCards(sid).find((c) => c.name === name);
      const isImage = !!tile && tileKindOf(tile) === 'image';

      const [content, setContent] = useState(null); // { text } | { url }
      const [draftName, setDraftName] = useState(name);
      const [status, setStatus] = useState('');
      const [error, setError] = useState('');
      const latest = useRef(null); // text still to be saved, or null
      const timer = useRef(null);
      const gutterRef = useRef(null);

      useEffect(() => { setDraftName(name); }, [name]);
      useEffect(() => {
        let alive = true;
        setContent(null); setError(''); setStatus('');
        if (!tile) return undefined;
        readBack(sid, name).then(
          (r) => { if (alive) setContent(r.imageBase64 ? { url: 'data:' + r.mime + ';base64,' + r.imageBase64 } : { text: r.text || '' }); },
          (e) => { if (alive) setError(e.message); });
        return () => { alive = false; };
      }, [sid, name, !!tile]);

      const flush = useCallback(async () => {
        clearTimeout(timer.current);
        const text = latest.current;
        // Never write back a file whose tile is gone (removed, or already sent).
        if (text === null || !loadCards(sid).some((c) => c.name === name)) return;
        latest.current = null;
        try {
          const r = await saveText(sid, name, text);
          persistCards(sid, loadCards(sid).map((c) => (c.name === name ? Object.assign({}, c, { bytes: r.bytes, lines: r.lines, tokens: estimateTokens(text) }) : c)));
          setStatus('saved');
        } catch (e) { setError(e.message); }
      }, [sid, name]);
      useEffect(() => () => { flush(); }, [flush]); // closing or switching tabs keeps the last edit

      if (!tile) return h('div', { className: 'dcp-panel' }, h('div', { className: 'dcp-message' }, t('gone')));
      const text = content && content.text;
      const lines = typeof text === 'string' ? lineCount(text) : 0;
      const rename = async () => {
        const next = draftName.trim();
        if (!next || next === name) { setDraftName(name); return; }
        await flush();
        try { const r = await ownerRenameTile(tile, next, sid); setError(''); setName(r.name); } catch (e) { setDraftName(name); setError(e.message); }
      };
      return h('div', { className: 'dcp-panel' },
        h('div', { className: 'dcp-head' },
          h('input', {
            className: 'dcp-name', value: draftName, 'aria-label': t('renameLabel'), title: t('renameLabel'), spellCheck: false,
            onChange: (e) => setDraftName(e.target.value), onBlur: rename,
            onKeyDown: (e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') { e.stopPropagation(); setDraftName(name); }
            },
          }),
          h('div', { className: 'dcp-actions' },
            isImage ? null : h(PanelButton, { onClick: async () => { await flush(); await ownerConvert(tile, sid); } }, t('insertInline')),
            h(PanelButton, { onClick: () => { navigator.clipboard.writeText(mentionFor(tile.rel)).then(() => setStatus('copied'), (e) => setError(e.message)); } }, t('copyMention')),
            h(PanelButton, { onClick: () => { latest.current = null; ownerRemove(tile, { sid }); } }, t('removeFile')))),
        h('div', { className: 'dcp-body' },
          !content ? h('div', { className: 'dcp-message' }, error || t('loading'))
            : content.url ? h('div', { className: 'dcp-image' }, h('img', { src: content.url, alt: name }))
              : [
                  h('pre', { key: 'g', ref: gutterRef, className: 'dcp-gutter', 'aria-hidden': true }, Array.from({ length: lines || 1 }, (_, i) => i + 1).join('\n')),
                  h('textarea', {
                    key: 'e', className: 'dcp-editor', value: text, wrap: 'off', spellCheck: false, 'aria-label': name,
                    onScroll: (e) => { if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop; },
                    onBlur: flush,
                    onChange: (e) => {
                      latest.current = e.target.value;
                      setContent({ text: e.target.value }); setStatus(''); setError('');
                      clearTimeout(timer.current);
                      timer.current = setTimeout(flush, 600);
                    },
                  }),
                ]),
        h('div', { className: 'dcp-foot' },
          h('span', null, [
            isImage ? '' : t('lineTotal', { n: lines }), fmtBytes(tile.bytes || 0),
            typeof text === 'string' ? t('tokenTotal', { n: fmtTokens(estimateTokens(text)) }) : '',
          ].filter(Boolean).join(' · ')),
          h('span', { className: error ? 'dcp-error' : undefined, role: 'status' },
            error || (status ? t(status) : isImage ? '' : t('savesAutomatically')))),
      );
    }

    // =================================================================
    // Paste interception
    // =================================================================
    async function stageImageFile(file, sid) {
      let png = file, mime = 'image/png';
      try { png = await blobToPngBlob(file); } catch { mime = file.type || 'image/png'; }
      const bytes = new Uint8Array(await png.arrayBuffer());
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      const r = await stageImage(sid, pasteName((mime.split('/')[1] || 'png').replace('jpeg', 'jpg'), 'image'), mime, btoa(binary));
      return { name: r.filename, rel: r.rel, bytes: r.bytes, lines: 0, mime, secret: false, kind: TILE_KINDS.image };
    }
    // Whether pasted images should become files. "Automatic" asks the host what
    // the session's model declares; a model that declares nothing gets the image
    // the normal way, exactly as DSH itself decides.
    async function imagesAsFiles(sid) {
      if (SETTINGS.imageMode === 'file-always') return true;
      if (SETTINGS.imageMode === 'native') return false;
      try { return (await api('GET', '/vision?session=' + encodeURIComponent(sid))).image === false; } catch { return false; }
    }

    // Official insertion path: inputActions.setDraft (the only draft API) inserts at
    // the caret by reconstructing before + text + after. execCommand is the fallback
    // when the slot does not provide setDraft.
    function readComposerSelection(composerEl) {
      try {
        if (!composerEl) return null;
        if (composerEl.querySelector && composerEl.querySelector('[data-lexical-decorator]')) return null;
        const selection = window.getSelection();
        if (!selection || selection.rangeCount === 0) return null;
        const range = selection.getRangeAt(0);
        if (!composerEl.contains(range.startContainer) || !composerEl.contains(range.endContainer)) return null;
        const probe = document.createRange();
        probe.selectNodeContents(composerEl);
        probe.setEnd(range.startContainer, range.startOffset);
        const start = probe.toString().length;
        probe.setEnd(range.endContainer, range.endOffset);
        const end = probe.toString().length;
        return end >= start ? { start, end } : null;
      } catch { return null; }
    }

    // Puts the caret after `textBefore`. The editor renders line breaks as blocks,
    // not characters, so they are left out of the count; counting them put the caret
    // inside the next mention. Only the latest request may move the caret.
    let caretRequest = 0;
    function restoreComposerCaret(composerEl, textBefore) {
      if (!composerEl) return;
      const request = ++caretRequest;
      const offset = textBefore.replace(/\n/g, '').length;
      // The host re-renders the draft asynchronously, so a single rAF can walk a
      // stale DOM: the inserted text is not there yet, the walk finds no target
      // and the caret is left wherever the last click left it (measured: a
      // convert on the last tile ended unfocused with the caret at composer
      // start). Walk again on following frames until the target exists.
      let tries = 0;
      const place = () => {
        if (request !== caretRequest) return;
        try {
          const walker = document.createTreeWalker(composerEl, NodeFilter.SHOW_TEXT);
          let seen = 0, target = null, targetOffset = 0;
          while (walker.nextNode()) {
            const node = walker.currentNode;
            const len = node.nodeValue ? node.nodeValue.length : 0;
            if (seen + len >= offset) { target = node; targetOffset = offset - seen; break; }
            seen += len;
          }
          if (!target) {
            if (++tries < 30 && typeof window.requestAnimationFrame === 'function') { window.requestAnimationFrame(place); }
            return;
          }
          const selection = window.getSelection();
          if (!selection) return;
          const range = document.createRange();
          range.setStart(target, targetOffset);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
          if (typeof composerEl.focus === 'function') composerEl.focus();
        } catch {}
      };
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(place); else place();
    }

    // Range.toString() measures the DOM's textContent, which misses the newline
    // characters a contenteditable renders as block boundaries — so caret offsets
    // only line up with the draft string when the two lengths match. When they do
    // not, slicing at the DOM offset cuts mid-token (observed: a mention split at
    // its last two characters, line fragments displaced), so fall back to the
    // lossless append instead of guessing.
    function caretOffsetsAlign(composerEl, base) {
      if (!composerEl) return false;
      try {
        const probe = document.createRange();
        probe.selectNodeContents(composerEl);
        return probe.toString().length === String(base == null ? '' : base).length;
      } catch { return false; }
    }

    function insertDraftText(text, draft, setDraft, composerEl) {
      if (typeof setDraft !== 'function' || text === '') return false;
      const base = typeof draft === 'string' ? draft : '';
      const caretRaw = readComposerSelection(composerEl);
      const caret = caretRaw !== null && caretOffsetsAlign(composerEl, base) ? caretRaw : null;
      // Append through the official setDraft API and report success: callers
      // treat `false` as "insertion failed" and fall back to execCommand, which
      // would insert the text a SECOND time at the live selection (observed:
      // duplicated / concatenated mentions after rapid pastes). setDraft is the
      // documented official path and reliably re-renders the composer.
      if (caret === null) {
        const next = base === '' ? text : base + '\n' + text;
        setDraft(next);
        restoreComposerCaret(composerEl, next);
        return true;
      }
      const before = base.slice(0, caret.start);
      const after = base.slice(caret.end);
      const lead = before === '' || before.slice(-1) === '\n' ? '' : '\n';
      const tail = after === '' || after.slice(0, 1) === '\n' ? '' : '\n';
      const inserted = lead + text + tail;
      setDraft(before + inserted + after);
      restoreComposerCaret(composerEl, before + inserted);
      return true;
    }

    function insertAtComposer(composerEl, setDraft, draft, text) {
      if (typeof setDraft === 'function' && insertDraftText(text, draft, setDraft, composerEl)) return;
      insertIntoComposer(text, composerEl);
    }

    function pasteHandler(e, composerEl, setDraft, sessionIdOverride, draft) {
      const cd = e.clipboardData;
      if (!cd) return false;
      const sid = normSid(sessionIdOverride || sessionIdOf(composerEl)) || 'session';
      // Chrome lists a copied image only in `items`, not in `types`.
      const files = Array.from(cd.items || []).filter((it) => it.kind === 'file').map((it) => it.getAsFile()).filter(Boolean);
      const images = files.filter((f) => /^image\//.test(f.type));
      const text = cd.getData('text/plain') || '';
      const stageThisText = SETTINGS.enableTextToFile && !files.length
        && (text.length > SETTINGS.charThreshold || lineCount(text) > SETTINGS.lineThreshold);
      const addFiles = ownerAddFilesFor(sid);
      // Only plain image pastes are ours to route; mixed files stay with DSH.
      const routeImages = images.length > 0 && images.length === files.length && SETTINGS.imageMode !== 'native'
        && (addFiles || SETTINGS.imageMode === 'file-always');
      if (!stageThisText && !routeImages) return false;

      e.preventDefault();
      if (stageThisText) stagePastedText(text, sid, { composerEl, setDraft, draft });
      else routePastedImages(images, sid, addFiles, { composerEl, setDraft, draft });
      return true;
    }
    async function routePastedImages(images, sid, addFiles, target) {
      if (!(await imagesAsFiles(sid))) { addFiles(images, new Set()); return; }
      for (const image of images) {
        try { await ownerAddTile(sid, await stageImageFile(image, sid), target); } catch (err) {
          showNotice(sid, copy('imageFailed'));
          if (SETTINGS.debug) console.warn('[dsh-clean-paste] image: ' + (err && err.message));
          return;
        }
      }
      if (SETTINGS.imageMode !== 'file-always') showNotice(sid, copy('imageAsFile'));
    }
    // ===================== Pixel Mascots =====================
    // What this plugin brings to dsh-pixel-mascots, if that is installed: a hat, a paper
    // clip, a snack, and one of them files a really large paste away. The service:
    // https://github.com/DumiFlex/pixel-mascots/blob/main/docs/other-plugins.md
    // Nothing has to keep out of their way: they stand on the message box, and the cards are in it.
    const MASCOT_TOKENS = 5000; // smaller pastes are nothing to talk about
    const MASCOT_WAIT_MS = 3000; // they hold still while you type, and a paste counts as typing
    let mascotGuest = null;
    function mascotThings() {
      const k = '#17131f';
      return {
        id: 'clean-paste', name: 'Clean Paste',
        pictures: {
          hat: {
            rows: ['......k......', '.....kwk.....', '....kwwwk....', '...kwwsgwk...', '..kwgwsggwk..', '.kwwwwsgwgwk.', 'kkkkkkkkkkkkk', 'kwgwwgwsggwsk', '.kkkkkkkkkkk.'],
            colours: { k, w: '#ffffff', s: '#dfe5ec', g: '#a9b4c2' },
          },
          clip: {
            rows: ['.kkkkk.', 'kbbbbbk', 'kbkkkbk', 'kbkbkbk', 'kbkbkbk', 'kbkbkbk', 'kbkbbbk', 'kbkkkk.', 'kbbbk..', '.kkk...'],
            colours: { k, b: '#6cb4f0' },
          },
          cookie: {
            rows: ['....kkk....', '..kkoookk..', '.koolooook.', 'koloooooOOk', 'koookkkoOOk', '.kOk.kwwwwk', '..k..krwrwk', '.....kkkkk.'],
            colours: { k, o: '#e8b566', l: '#ffdf9e', O: '#c08a3e', w: '#ffffff', r: '#e2495b' },
          },
          file: {
            rows: ['kkkkkk...', 'kwwwwkk..', 'kwggwkwk.', 'kwwwwkkkk', 'kwggggwwk', 'kwwwwwwwk', 'kwgggggwk', 'kwwwwwwwk', 'kwggggwwk', 'kwwwwwwwk', 'kkkkkkkkk'],
            colours: { k, w: '#ffffff', g: '#6cb4f0' },
          },
        },
        outfits: [
          { id: 'hat', name: copy('mascotHat'), on: 'head', picture: 'hat', pin: [6, 7] },
          { id: 'clip', name: copy('mascotClip'), on: 'neck', picture: 'clip', rarity: 'uncommon' },
        ],
        snacks: [{ id: 'cookie', name: copy('mascotCookie'), picture: 'cookie' }],
        tricks: [{
          id: 'file', name: copy('mascotFile'),
          steps: [
            { do: 'show', picture: 'file', at: 'front', ms: 1600 },
            { do: 'play', what: 'take', or: 'tap' },
            { do: 'throw', picture: 'file', at: 'up' },
            { do: 'burst', from: 'head', colours: ['#ffffff', '#6cb4f0', '#a9b4c2'], count: 10, far: 40 },
            { do: 'play', what: 'done', or: 'tap' },
          ],
        }],
      };
    }
    function meetMascots(ctx) {
      ctx.inject(['pixelMascots'], (side) => {
        side.effect(() => {
          const language = () => { try { return ctx.locale.getLocale().active; } catch { return ''; } };
          let spoken = language();
          mascotGuest = side.pixelMascots.add(mascotThings());
          const stop = ctx.locale.subscribe && ctx.locale.subscribe(() => {
            if (language() === spoken) return;
            spoken = language();
            mascotGuest.remove();
            mascotGuest = side.pixelMascots.add(mascotThings());
          });
          return () => {
            if (typeof stop === 'function') stop();
            mascotGuest.remove();
            mascotGuest = null;
          };
        }, 'dsh-clean-paste: pixel mascots');
      });
    }
    function tellMascots(tokens) {
      if (tokens < MASCOT_TOKENS) return;
      setTimeout(() => { if (mascotGuest) mascotGuest.react('file', { text: copy('mascotSaved', { n: fmtTokens(tokens) }) }); }, MASCOT_WAIT_MS);
    }

    async function stagePastedText(text, sid, target) {
      try {
        const r = await stageText(sid, text, SETTINGS.smartAutoNaming ? smartName(text) : pasteName('txt'));
        await ownerAddTile(sid, {
          name: r.filename, rel: r.rel, bytes: r.bytes, lines: r.lines, mime: 'text/plain',
          secret: SETTINGS.warnOnSecrets && detectSecrets(text) > 0, kind: TILE_KINDS.paste, tokens: estimateTokens(text),
        }, target);
        tellMascots(estimateTokens(text));
      } catch (err) {
        // Nothing may be lost: insert the text after all. The draft may have
        // changed while saving, so splice into the current one.
        const now = getDraftText(sid);
        insertAtComposer(target.composerEl, target.setDraft, now === null ? target.draft : now, text);
        showNotice(sid, copy(/413|too.large/i.test(String(err && err.message)) ? 'tooLarge' : 'stageFailed'));
        if (SETTINGS.debug) console.warn('[dsh-clean-paste] paste: ' + (err && err.message));
      }
    }

    // ===================== Paste guard (official composer API) =====================
    // Registers into conversation.input.left so it receives the official
    // inputActions.setDraft + useInput props. It registers ONE capture-phase
    // document paste listener and drives the official setDraft API (execCommand
    // fallback).
    const emptyUseInput = (selector) => selector({ draft: '' });
    const selectDraft = (state) => (state != null && typeof state.draft === 'string' ? state.draft : '');
    // A paste event carries no modifier keys, so Ctrl/Cmd+Shift+V is recognised
    // by the keydown right before it.
    let bypassUntil = 0;
    function onBypassKey(e) {
      if (String(e.key).toLowerCase() === 'v' && (e.ctrlKey || e.metaKey)) bypassUntil = e.shiftKey ? Date.now() + 1000 : 0;
    }

    function DcpPasteGuard(props) {
      const useInput = typeof props.useInput === 'function' ? props.useInput : emptyUseInput;
      const inputActions = props.inputActions;
      const setDraft = inputActions && typeof inputActions.setDraft === 'function' ? inputActions.setDraft : null;
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : '';
      // Refresh the ref on EVERY render: the listener below must read the live
      // draft, not the one captured on first mount.
      const currentDraft = useInput(selectDraft);
      const draftRef = useRef(currentDraft);
      draftRef.current = currentDraft;

      // Single-owner wiring: this composer's live draft access feeds the owner
      // (the only surface that receives inputActions — NOTES 1g), and every
      // draft the guard sees is noted for mention→tile reconciliation.
      useEffect(() => {
        // Registered even without a props session id (hero composer): the
        // default key '' is the fallback ownerController resolves to.
        ownerRegister(sessionId || '', {
          getDraft: () => draftRef.current,
          setDraft: typeof setDraft === 'function' ? setDraft : null,
        });
        return () => ownerUnregister(sessionId || '');
      }, [sessionId, setDraft]);
      useEffect(() => {
        if (sessionId) ownerNoteDraft(sessionId, currentDraft);
      }, [sessionId, currentDraft]);

      useEffect(() => {
        function onPaste(e) {
          if (e.defaultPrevented) return; // another mounted composer took it
          const composerEl = composerFromEvent(e.target);
          if (!composerEl) return;
          // Main and sidebar chat each mount a guard: only the one that owns
          // this composer may answer, or the mention lands in the wrong draft.
          const at = normSid(sessionIdOf(composerEl));
          if (at && sessionId && at !== normSid(sessionId)) return;
          if (Date.now() < bypassUntil) { bypassUntil = 0; return; }
          // preventDefault alone leaves the editor's own paste handler inserting
          // the text, and other plugins (modlens) taking the same image; stop both.
          if (pasteHandler(e, composerEl, setDraft, sessionId, draftRef.current)) e.stopImmediatePropagation();
          loadSettings(); // for the next paste
        }
        document.addEventListener('keydown', onBypassKey, true);
        document.addEventListener('paste', onPaste, true);
        return () => {
          document.removeEventListener('keydown', onBypassKey, true);
          document.removeEventListener('paste', onPaste, true);
        };
      }, [sessionId, setDraft]);

      return null;
    }

    // =================================================================
    // SETTINGS — the Plugins page renders a bundle's own configuration through
    // `plugins.bundle.config`, keyed by the bundle's package name (see the
    // ui-plugin-manager README, "Configuration pages"). The frame, the value
    // fields and the staging model come from dsh-client-ui-primitives; the
    // values are staged over the Host-served `dsh-clean-paste` namespace and
    // written on Save, so a bundle that is off shows no form at all.
    // =================================================================
    const CONFIG_NS = 'dsh-clean-paste';
    const SETTINGS_NS = 'settings.dcp';

    // The primitives are a separate client package: resolve them once, and skip
    // the settings card (never the cards, viewer or paste guard) if they are not.
    let PRIMITIVES = null;
    try { PRIMITIVES = require('@deepseek-ai/dsh-client-ui-primitives'); } catch (e) { PRIMITIVES = null; }

    const SETTINGS_COPY = {
      en: {
        summary: 'Turn large pastes into workspace files, referenced by mention.',
        unavailable: 'The host does not serve these settings right now.',
        readOnly: 'This installation stores settings read-only.',
        save: 'Save', saving: 'Saving…',
        saveFailed: 'The host did not accept those values; they are kept for you to correct.',
        overridden: 'Overridden', reset: 'Reset', invalidValue: 'Not a valid value',
        charThreshold: 'Character threshold',
        charThresholdHint: 'A text paste longer than this becomes a file.',
        lineThreshold: 'Line threshold',
        lineThresholdHint: 'A paste with more lines than this becomes a file.',
        maxPasteBytes: 'Maximum paste size (bytes)',
        maxPasteBytesHint: 'Larger pastes stay inline with a notice.',
        readPageTokens: 'Tokens per read',
        readPageTokensHint: 'Most the model gets from one read; it can ask for the next part. Lower it for small context windows, 0 turns the limit off.',
        saveDir: 'Save directory',
        saveDirHint: 'Workspace-relative folder for staged files. An absolute path is accepted when it sits inside the workspace.',
        imageMode: 'Pasted images',
        'imageMode.file-for-non-vision': 'Automatic',
        'imageMode.file-for-non-vision.hint': 'Attach the image if the current model can view images, otherwise save it as a file.',
        'imageMode.native': 'Always attach',
        'imageMode.native.hint': 'Leave images to DSH. It refuses to send them to a model that cannot view images.',
        'imageMode.file-always': 'Always save as file',
        'imageMode.file-always.hint': 'Write every pasted image to the save folder and mention it.',
        readPageScope: 'Limit reads of',
        'readPageScope.staged': 'Pasted and attached files',
        'readPageScope.staged.hint': 'Other files in the workspace are read as usual.',
        'readPageScope.all': 'Every file',
        'readPageScope.all.hint': 'Saves the most context, but the model needs more steps to read long source files.',
        browse: 'Browse…',
        browseHint: 'Pick the folder with the workspace directory chooser.',
        enableTextToFile: 'Convert large pastes to files',
        enableTextToFileHint: 'Off keeps every text paste inline.',
        smartAutoNaming: 'Smart file names',
        smartAutoNamingHint: 'Name a file from its first heading or detected language.',
        warnOnSecrets: 'Warn on secrets',
        warnOnSecretsHint: 'Show a warning when a paste looks like it holds a password, key or token.',
        cleanupOnSessionDelete: 'Remove files when a session is archived',
        cleanupOnSessionDeleteHint: 'Deletes only the files pasted in that session. A restored session will no longer find them.',
        releaseOldReads: 'Shorten old reads',
        releaseOldReadsHint: 'Two messages later, replace what the model read from these files with a one-line pointer. The chat still shows it.',
        debug: 'Debug logging',
        debugHint: 'Write extra lines to the browser console.',
      },
      zh: {
        summary: '把大块粘贴转成工作区文件，用提及引用。',
        unavailable: '宿主当前没有提供这些设置。',
        readOnly: '这个安装的设置是只读的。',
        save: '保存', saving: '保存中…',
        saveFailed: '宿主没有接受这些值；已保留供你修改。',
        overridden: '已覆盖', reset: '重置', invalidValue: '不是有效的值',
        charThreshold: '字符阈值',
        charThresholdHint: '超过这个长度的文本粘贴会存成文件。',
        lineThreshold: '行数阈值',
        lineThresholdHint: '超过这个行数的粘贴会存成文件。',
        maxPasteBytes: '最大粘贴体积（字节）',
        maxPasteBytesHint: '更大的粘贴保持为文本，并给出提示。',
        readPageTokens: '每次读取的 token 数',
        readPageTokensHint: '模型每次读取粘贴文件时最多得到的内容，可继续读取下一部分。上下文窗口较小时请调低，0 表示不限制。',
        saveDir: '保存目录',
        saveDirHint: '存放暂存文件的工作区相对目录；位于工作区内的绝对路径也可以。',
        imageMode: '粘贴的图片',
        'imageMode.file-for-non-vision': '自动',
        'imageMode.file-for-non-vision.hint': '当前模型能查看图片时直接附加，否则保存为文件。',
        'imageMode.native': '始终附加',
        'imageMode.native.hint': '交给 DSH 处理；模型无法查看图片时，DSH 会拒绝发送。',
        'imageMode.file-always': '始终存为文件',
        'imageMode.file-always.hint': '把每张粘贴的图片写入保存目录并引用。',
        readPageScope: '限制读取的文件',
        'readPageScope.staged': '粘贴和附加的文件',
        'readPageScope.staged.hint': '工作区中的其他文件照常读取。',
        'readPageScope.all': '所有文件',
        'readPageScope.all.hint': '最节省上下文，但模型读取较长的源文件时需要更多步骤。',
        browse: '浏览…',
        browseHint: '用工作区目录选择器挑一个文件夹。',
        enableTextToFile: '把大块粘贴转成文件',
        enableTextToFileHint: '关闭后，所有粘贴都保持为文本。',
        smartAutoNaming: '智能文件名',
        smartAutoNamingHint: '按首个标题或识别出的语言命名文件。',
        warnOnSecrets: '疑似密钥时提醒',
        warnOnSecretsHint: '粘贴内容疑似含密码、密钥或令牌时显示提醒。',
        cleanupOnSessionDelete: '归档会话时清理文件',
        cleanupOnSessionDeleteHint: '仅删除该会话粘贴的文件；恢复会话后将无法再找到它们。',
        releaseOldReads: '精简旧的读取内容',
        releaseOldReadsHint: '两条消息之后，把模型从这些文件读取的内容替换为一行提示；聊天中仍会显示。',
        debug: '调试日志',
        debugHint: '向浏览器控制台写入更多信息。',
      },
      ja: {
        summary: '大きな貼り付けをワークスペースのファイルに変え、メンションで参照します。',
        unavailable: '現在、ホストからこれらの設定を取得できません。',
        readOnly: 'この環境では設定は読み取り専用です。',
        save: '保存',
        saving: '保存中…',
        saveFailed: 'ホストがこの値を受け付けませんでした。修正できるように入力内容は残してあります。',
        overridden: '変更済み',
        reset: 'リセット',
        invalidValue: '無効な値です',
        charThreshold: '文字数のしきい値',
        charThresholdHint: 'これより長いテキストを貼り付けるとファイルになります。',
        lineThreshold: '行数のしきい値',
        lineThresholdHint: 'これより行数の多いテキストを貼り付けるとファイルになります。',
        maxPasteBytes: '貼り付けの最大サイズ（バイト）',
        maxPasteBytesHint: 'これより大きい貼り付けはテキストのまま残り、通知が表示されます。',
        readPageTokens: '1 回の読み取りのトークン数',
        readPageTokensHint: 'モデルが 1 回の読み取りで受け取る最大量です。続きは追加で読み取れます。コンテキストウィンドウが小さい場合は下げてください。0 で無制限になります。',
        saveDir: '保存先フォルダー',
        saveDirHint: 'ファイルを保存するフォルダーです。ワークスペースからの相対パスで指定します。ワークスペース内であれば絶対パスも使えます。',
        imageMode: '貼り付けた画像',
        'imageMode.file-for-non-vision': '自動',
        'imageMode.file-for-non-vision.hint': '現在のモデルが画像を認識できる場合は添付し、できない場合はファイルとして保存します。',
        'imageMode.native': '常に添付',
        'imageMode.native.hint': '画像の扱いを DSH に任せます。画像を認識できないモデルには、DSH が送信を拒否します。',
        'imageMode.file-always': '常にファイルとして保存',
        'imageMode.file-always.hint': '貼り付けた画像をすべて保存先フォルダーに書き込み、メンションで参照します。',
        readPageScope: '読み取りを制限する対象',
        'readPageScope.staged': '貼り付けたファイルと添付ファイル',
        'readPageScope.staged.hint': 'ワークスペース内のほかのファイルは通常どおり読み取ります。',
        'readPageScope.all': 'すべてのファイル',
        'readPageScope.all.hint': 'コンテキストを最も節約できますが、長いソースファイルを読むのに必要な手順が増えます。',
        browse: '参照…',
        browseHint: 'ワークスペースのフォルダー選択画面でフォルダーを選びます。',
        enableTextToFile: '大きな貼り付けをファイルに変換',
        enableTextToFileHint: 'オフにすると、貼り付けたテキストはすべてそのまま残ります。',
        smartAutoNaming: 'スマートなファイル名',
        smartAutoNamingHint: '最初の見出しや検出した言語からファイル名を付けます。',
        warnOnSecrets: '機密情報の警告',
        warnOnSecretsHint: '貼り付けた内容にパスワード、キー、トークンが含まれていそうなときに警告を表示します。',
        cleanupOnSessionDelete: 'セッションのアーカイブ時にファイルを削除',
        cleanupOnSessionDeleteHint: 'そのセッションで貼り付けたファイルだけを削除します。セッションを復元しても、ファイルは元に戻りません。',
        releaseOldReads: '古い読み取り結果を短縮',
        releaseOldReadsHint: '2 つ後のメッセージから、モデルがこれらのファイルから読み取った内容を 1 行の案内に置き換えます。チャットには引き続き表示されます。',
        debug: 'デバッグログ',
        debugHint: 'ブラウザーのコンソールに詳しい情報を出力します。',
      },
      es: {
        summary: 'Convierte los textos pegados grandes en archivos del espacio de trabajo y los menciona en el mensaje.',
        unavailable: 'El host no ofrece estos ajustes en este momento.',
        readOnly: 'En esta instalación los ajustes son de solo lectura.',
        save: 'Guardar',
        saving: 'Guardando…',
        saveFailed: 'El host no aceptó estos valores; se conservan para que pueda corregirlos.',
        overridden: 'Modificado',
        reset: 'Restablecer',
        invalidValue: 'Valor no válido',
        charThreshold: 'Límite de caracteres',
        charThresholdHint: 'Un texto pegado más largo que esto se convierte en archivo.',
        lineThreshold: 'Límite de líneas',
        lineThresholdHint: 'Un texto pegado con más líneas que estas se convierte en archivo.',
        maxPasteBytes: 'Tamaño máximo de lo pegado (bytes)',
        maxPasteBytesHint: 'Si es más grande, se queda como texto y aparece un aviso.',
        readPageTokens: 'Tokens por lectura',
        readPageTokensHint: 'Lo máximo que el modelo recibe en una lectura; puede pedir la parte siguiente. Redúzcalo si la ventana de contexto es pequeña; con 0 no hay límite.',
        saveDir: 'Carpeta de guardado',
        saveDirHint: 'Carpeta para los archivos, relativa al espacio de trabajo. También se acepta una ruta absoluta si está dentro del espacio de trabajo.',
        imageMode: 'Imágenes pegadas',
        'imageMode.file-for-non-vision': 'Automático',
        'imageMode.file-for-non-vision.hint': 'Adjunta la imagen si el modelo actual puede ver imágenes; si no, la guarda como archivo.',
        'imageMode.native': 'Adjuntar siempre',
        'imageMode.native.hint': 'Deja las imágenes en manos de DSH, que se niega a enviarlas a un modelo que no puede verlas.',
        'imageMode.file-always': 'Guardar siempre como archivo',
        'imageMode.file-always.hint': 'Guarda cada imagen pegada en la carpeta de guardado y la menciona.',
        readPageScope: 'Limitar la lectura de',
        'readPageScope.staged': 'Archivos pegados y adjuntos',
        'readPageScope.staged.hint': 'Los demás archivos del espacio de trabajo se leen como siempre.',
        'readPageScope.all': 'Todos los archivos',
        'readPageScope.all.hint': 'Es lo que más contexto ahorra, pero el modelo necesita más pasos para leer archivos de código largos.',
        browse: 'Examinar…',
        browseHint: 'Elija la carpeta con el selector del espacio de trabajo.',
        enableTextToFile: 'Convertir textos grandes en archivos',
        enableTextToFileHint: 'Si lo desactiva, todo lo pegado se queda como texto.',
        smartAutoNaming: 'Nombres de archivo inteligentes',
        smartAutoNamingHint: 'Nombra el archivo según su primer título o el lenguaje detectado.',
        warnOnSecrets: 'Avisar de datos secretos',
        warnOnSecretsHint: 'Muestra un aviso cuando lo pegado parece contener una contraseña, una clave o un token.',
        cleanupOnSessionDelete: 'Eliminar los archivos al archivar una sesión',
        cleanupOnSessionDeleteHint: 'Elimina solo los archivos pegados en esa sesión. Si la restaura, ya no los encontrará.',
        releaseOldReads: 'Acortar lecturas antiguas',
        releaseOldReadsHint: 'Dos mensajes después, sustituye lo que el modelo leyó de estos archivos por una referencia de una línea. En el chat se sigue viendo.',
        debug: 'Registro de depuración',
        debugHint: 'Escribe información adicional en la consola del navegador.',
      },
      fr: {
        summary: 'Transforme les gros textes collés en fichiers de l’espace de travail, cités par une mention.',
        unavailable: 'L’hôte ne propose pas ces réglages pour le moment.',
        readOnly: 'Dans cette installation, les réglages sont en lecture seule.',
        save: 'Enregistrer',
        saving: 'Enregistrement…',
        saveFailed: 'L’hôte n’a pas accepté ces valeurs ; elles sont conservées pour que vous puissiez les corriger.',
        overridden: 'Modifié',
        reset: 'Réinitialiser',
        invalidValue: 'Valeur non valide',
        charThreshold: 'Seuil de caractères',
        charThresholdHint: 'Un texte collé plus long que cela devient un fichier.',
        lineThreshold: 'Seuil de lignes',
        lineThresholdHint: 'Un texte collé qui compte plus de lignes devient un fichier.',
        maxPasteBytes: 'Taille maximale du collage (octets)',
        maxPasteBytesHint: 'Au-delà, le contenu reste du texte et un avis s’affiche.',
        readPageTokens: 'Tokens par lecture',
        readPageTokensHint: 'Le maximum que le modèle reçoit en une lecture ; il peut demander la suite. Réduisez-le si la fenêtre de contexte est petite, 0 supprime la limite.',
        saveDir: 'Dossier d’enregistrement',
        saveDirHint: 'Dossier des fichiers, relatif à l’espace de travail. Un chemin absolu est accepté s’il se trouve dans l’espace de travail.',
        imageMode: 'Images collées',
        'imageMode.file-for-non-vision': 'Automatique',
        'imageMode.file-for-non-vision.hint': 'Joint l’image si le modèle actuel peut voir les images, sinon l’enregistre dans un fichier.',
        'imageMode.native': 'Toujours joindre',
        'imageMode.native.hint': 'Laisse DSH gérer les images. Il refuse de les envoyer à un modèle qui ne peut pas les voir.',
        'imageMode.file-always': 'Toujours enregistrer dans un fichier',
        'imageMode.file-always.hint': 'Écrit chaque image collée dans le dossier d’enregistrement et la mentionne.',
        readPageScope: 'Limiter la lecture de',
        'readPageScope.staged': 'Fichiers collés et joints',
        'readPageScope.staged.hint': 'Les autres fichiers de l’espace de travail sont lus normalement.',
        'readPageScope.all': 'Tous les fichiers',
        'readPageScope.all.hint': 'Économise le plus de contexte, mais le modèle a besoin de plus d’étapes pour lire les longs fichiers source.',
        browse: 'Parcourir…',
        browseHint: 'Choisissez le dossier avec le sélecteur de l’espace de travail.',
        enableTextToFile: 'Convertir les gros collages en fichiers',
        enableTextToFileHint: 'Désactivé, tout texte collé reste du texte.',
        smartAutoNaming: 'Noms de fichiers intelligents',
        smartAutoNamingHint: 'Nomme le fichier d’après son premier titre ou le langage détecté.',
        warnOnSecrets: 'Signaler les secrets',
        warnOnSecretsHint: 'Affiche un avertissement quand le contenu collé semble contenir un mot de passe, une clé ou un jeton.',
        cleanupOnSessionDelete: 'Supprimer les fichiers à l’archivage d’une session',
        cleanupOnSessionDeleteHint: 'Supprime uniquement les fichiers collés dans cette session. Une session restaurée ne les retrouvera plus.',
        releaseOldReads: 'Raccourcir les anciennes lectures',
        releaseOldReadsHint: 'Deux messages plus tard, remplace ce que le modèle a lu dans ces fichiers par un renvoi d’une ligne. Le chat l’affiche toujours.',
        debug: 'Journal de débogage',
        debugHint: 'Écrit des informations supplémentaires dans la console du navigateur.',
      },
      de: {
        summary: 'Macht aus großen eingefügten Texten Dateien im Arbeitsbereich, die in der Nachricht erwähnt werden.',
        unavailable: 'Der Host stellt diese Einstellungen gerade nicht bereit.',
        readOnly: 'In dieser Installation sind die Einstellungen schreibgeschützt.',
        save: 'Speichern',
        saving: 'Wird gespeichert…',
        saveFailed: 'Der Host hat diese Werte nicht angenommen. Sie bleiben stehen, damit Sie sie korrigieren können.',
        overridden: 'Geändert',
        reset: 'Zurücksetzen',
        invalidValue: 'Ungültiger Wert',
        charThreshold: 'Zeichengrenze',
        charThresholdHint: 'Ein längerer eingefügter Text wird zur Datei.',
        lineThreshold: 'Zeilengrenze',
        lineThresholdHint: 'Ein eingefügter Text mit mehr Zeilen wird zur Datei.',
        maxPasteBytes: 'Maximale Größe beim Einfügen (Bytes)',
        maxPasteBytesHint: 'Größere Inhalte bleiben Text, und es erscheint ein Hinweis.',
        readPageTokens: 'Token pro Lesevorgang',
        readPageTokensHint: 'So viel bekommt das Modell höchstens auf einmal zu lesen; den nächsten Teil kann es anfordern. Senken Sie den Wert bei kleinem Kontextfenster, 0 hebt die Grenze auf.',
        saveDir: 'Speicherordner',
        saveDirHint: 'Ordner für die Dateien, relativ zum Arbeitsbereich. Ein absoluter Pfad geht auch, wenn er im Arbeitsbereich liegt.',
        imageMode: 'Eingefügte Bilder',
        'imageMode.file-for-non-vision': 'Automatisch',
        'imageMode.file-for-non-vision.hint': 'Hängt das Bild an, wenn das aktuelle Modell Bilder ansehen kann, und speichert es sonst als Datei.',
        'imageMode.native': 'Immer anhängen',
        'imageMode.native.hint': 'Überlässt Bilder DSH. Es sendet sie nicht an ein Modell, das keine Bilder ansehen kann.',
        'imageMode.file-always': 'Immer als Datei speichern',
        'imageMode.file-always.hint': 'Speichert jedes eingefügte Bild im Speicherordner und erwähnt es.',
        readPageScope: 'Lesen begrenzen bei',
        'readPageScope.staged': 'Eingefügte und angehängte Dateien',
        'readPageScope.staged.hint': 'Andere Dateien im Arbeitsbereich werden wie gewohnt gelesen.',
        'readPageScope.all': 'Alle Dateien',
        'readPageScope.all.hint': 'Spart am meisten Kontext, aber das Modell braucht mehr Schritte, um lange Quelldateien zu lesen.',
        browse: 'Durchsuchen…',
        browseHint: 'Wählen Sie den Ordner mit der Ordnerauswahl des Arbeitsbereichs.',
        enableTextToFile: 'Große Texte in Dateien umwandeln',
        enableTextToFileHint: 'Ausgeschaltet bleibt jeder eingefügte Text einfach Text.',
        smartAutoNaming: 'Passende Dateinamen',
        smartAutoNamingHint: 'Benennt die Datei nach der ersten Überschrift oder der erkannten Sprache.',
        warnOnSecrets: 'Vor Geheimnissen warnen',
        warnOnSecretsHint: 'Zeigt eine Warnung, wenn der eingefügte Text ein Passwort, einen Schlüssel oder ein Token zu enthalten scheint.',
        cleanupOnSessionDelete: 'Dateien beim Archivieren einer Sitzung entfernen',
        cleanupOnSessionDeleteHint: 'Löscht nur die Dateien, die in dieser Sitzung eingefügt wurden. Eine wiederhergestellte Sitzung findet sie nicht mehr.',
        releaseOldReads: 'Ältere Lesevorgänge kürzen',
        releaseOldReadsHint: 'Ersetzt zwei Nachrichten später das, was das Modell aus diesen Dateien gelesen hat, durch einen einzeiligen Verweis. Im Chat bleibt es sichtbar.',
        debug: 'Debug-Protokoll',
        debugHint: 'Schreibt zusätzliche Zeilen in die Browserkonsole.',
      },
      ru: {
        summary: 'Превращает большие вставки в файлы рабочей области и упоминает их в сообщении.',
        unavailable: 'Хост сейчас не предоставляет эти настройки.',
        readOnly: 'В этой установке настройки доступны только для чтения.',
        save: 'Сохранить',
        saving: 'Сохранение…',
        saveFailed: 'Хост не принял эти значения. Они оставлены, чтобы вы могли их исправить.',
        overridden: 'Изменено',
        reset: 'Сбросить',
        invalidValue: 'Недопустимое значение',
        charThreshold: 'Порог по символам',
        charThresholdHint: 'Вставленный текст длиннее этого значения становится файлом.',
        lineThreshold: 'Порог по строкам',
        lineThresholdHint: 'Вставленный текст, в котором больше строк, становится файлом.',
        maxPasteBytes: 'Максимальный размер вставки (байт)',
        maxPasteBytesHint: 'Вставка большего размера остаётся текстом, и появляется уведомление.',
        readPageTokens: 'Токенов за одно чтение',
        readPageTokensHint: 'Сколько модель получает за одно чтение, не больше; следующую часть она может запросить. Уменьшите значение, если окно контекста небольшое. 0 снимает ограничение.',
        saveDir: 'Папка для сохранения',
        saveDirHint: 'Папка для файлов относительно рабочей области. Абсолютный путь тоже подходит, если он ведёт внутрь рабочей области.',
        imageMode: 'Вставленные изображения',
        'imageMode.file-for-non-vision': 'Автоматически',
        'imageMode.file-for-non-vision.hint': 'Прикрепляет изображение, если текущая модель видит изображения, иначе сохраняет его как файл.',
        'imageMode.native': 'Всегда прикреплять',
        'imageMode.native.hint': 'Изображениями занимается DSH. Он не отправляет их модели, которая не видит изображения.',
        'imageMode.file-always': 'Всегда сохранять как файл',
        'imageMode.file-always.hint': 'Записывает каждое вставленное изображение в папку для сохранения и упоминает его.',
        readPageScope: 'Ограничивать чтение',
        'readPageScope.staged': 'Вставленные и прикреплённые файлы',
        'readPageScope.staged.hint': 'Остальные файлы рабочей области читаются как обычно.',
        'readPageScope.all': 'Все файлы',
        'readPageScope.all.hint': 'Экономит больше всего контекста, но на чтение длинных исходных файлов модели нужно больше шагов.',
        browse: 'Обзор…',
        browseHint: 'Выберите папку в окне выбора папок рабочей области.',
        enableTextToFile: 'Превращать большие вставки в файлы',
        enableTextToFileHint: 'Если выключить, весь вставленный текст остаётся текстом.',
        smartAutoNaming: 'Понятные имена файлов',
        smartAutoNamingHint: 'Называет файл по первому заголовку или распознанному языку.',
        warnOnSecrets: 'Предупреждать о секретах',
        warnOnSecretsHint: 'Показывает предупреждение, если во вставке, похоже, есть пароль, ключ или токен.',
        cleanupOnSessionDelete: 'Удалять файлы при архивации сеанса',
        cleanupOnSessionDeleteHint: 'Удаляет только файлы, вставленные в этом сеансе. Восстановленный сеанс их уже не найдёт.',
        releaseOldReads: 'Сокращать старые чтения',
        releaseOldReadsHint: 'Через два сообщения заменяет прочитанное моделью из этих файлов ссылкой в одну строку. В чате текст остаётся виден.',
        debug: 'Журнал отладки',
        debugHint: 'Записывает дополнительные строки в консоль браузера.',
      },
      pt: {
        summary: 'Transforma textos colados grandes em arquivos do espaço de trabalho, citados por uma menção.',
        unavailable: 'O host não está oferecendo estas configurações no momento.',
        readOnly: 'Nesta instalação, as configurações são somente leitura.',
        save: 'Salvar',
        saving: 'Salvando…',
        saveFailed: 'O host não aceitou estes valores; eles foram mantidos para você corrigir.',
        overridden: 'Alterado',
        reset: 'Redefinir',
        invalidValue: 'Valor inválido',
        charThreshold: 'Limite de caracteres',
        charThresholdHint: 'Um texto colado maior que isso vira um arquivo.',
        lineThreshold: 'Limite de linhas',
        lineThresholdHint: 'Um texto colado com mais linhas que isso vira um arquivo.',
        maxPasteBytes: 'Tamanho máximo do conteúdo colado (bytes)',
        maxPasteBytesHint: 'Acima disso, o conteúdo continua como texto e aparece um aviso.',
        readPageTokens: 'Tokens por leitura',
        readPageTokensHint: 'O máximo que o modelo recebe em uma leitura; ele pode pedir a próxima parte. Reduza se a janela de contexto for pequena; 0 remove o limite.',
        saveDir: 'Pasta de salvamento',
        saveDirHint: 'Pasta dos arquivos, relativa ao espaço de trabalho. Um caminho absoluto também vale se estiver dentro do espaço de trabalho.',
        imageMode: 'Imagens coladas',
        'imageMode.file-for-non-vision': 'Automático',
        'imageMode.file-for-non-vision.hint': 'Anexa a imagem se o modelo atual conseguir ver imagens; caso contrário, salva como arquivo.',
        'imageMode.native': 'Sempre anexar',
        'imageMode.native.hint': 'Deixa as imagens por conta do DSH, que se recusa a enviá-las a um modelo que não consegue vê-las.',
        'imageMode.file-always': 'Sempre salvar como arquivo',
        'imageMode.file-always.hint': 'Grava cada imagem colada na pasta de salvamento e a menciona.',
        readPageScope: 'Limitar a leitura de',
        'readPageScope.staged': 'Arquivos colados e anexados',
        'readPageScope.staged.hint': 'Os outros arquivos do espaço de trabalho são lidos normalmente.',
        'readPageScope.all': 'Todos os arquivos',
        'readPageScope.all.hint': 'É o que mais economiza contexto, mas o modelo precisa de mais etapas para ler arquivos de código longos.',
        browse: 'Procurar…',
        browseHint: 'Escolha a pasta no seletor do espaço de trabalho.',
        enableTextToFile: 'Converter textos grandes em arquivos',
        enableTextToFileHint: 'Desativado, todo texto colado continua como texto.',
        smartAutoNaming: 'Nomes de arquivo inteligentes',
        smartAutoNamingHint: 'Dá nome ao arquivo pelo primeiro título ou pela linguagem detectada.',
        warnOnSecrets: 'Avisar sobre dados secretos',
        warnOnSecretsHint: 'Mostra um aviso quando o conteúdo colado parece ter uma senha, uma chave ou um token.',
        cleanupOnSessionDelete: 'Remover os arquivos ao arquivar uma sessão',
        cleanupOnSessionDeleteHint: 'Exclui apenas os arquivos colados nessa sessão. Uma sessão restaurada não os encontrará mais.',
        releaseOldReads: 'Encurtar leituras antigas',
        releaseOldReadsHint: 'Duas mensagens depois, troca o que o modelo leu desses arquivos por uma referência de uma linha. O chat continua mostrando o texto.',
        debug: 'Registro de depuração',
        debugHint: 'Escreve informações extras no console do navegador.',
      },
    };

    function settingsLabels(t) {
      return {
        unavailable: t('unavailable'), readOnly: t('readOnly'), save: t('save'),
        saving: t('saving'), saveFailed: t('saveFailed'),
      };
    }

    // A boolean staged as text: the primitives ship a number and a text spec only,
    // so a boolean needs the same shape with a permissive parse.
    function settingsBoolField(field) {
      const truthy = { 'true': true, '1': true, 'yes': true, 'on': true };
      const falsy = { 'false': true, '0': true, 'no': true, 'off': true };
      return {
        field,
        format: (value) => (value ? 'true' : 'false'),
        parse: (text) => {
          const key = String(text).trim().toLowerCase();
          if (key === '') return { kind: 'clear' };
          if (truthy[key]) return { kind: 'set', value: true };
          if (falsy[key]) return { kind: 'set', value: false };
          return undefined; // invalid
        },
      };
    }

    class DcpSettingsForm {
      constructor(scope) {
        const P = PRIMITIVES;
        this.form = new P.SettingsFormModel(scope, [
          P.settingsNumberField('charThreshold'),
          P.settingsNumberField('lineThreshold'),
          P.settingsNumberField('maxPasteBytes'),
          P.settingsNumberField('readPageTokens'),
          P.settingsTextField('saveDir'),
          P.settingsTextField('imageMode'),
          P.settingsTextField('readPageScope'),
          settingsBoolField('enableTextToFile'),
          settingsBoolField('smartAutoNaming'),
          settingsBoolField('warnOnSecrets'),
          settingsBoolField('cleanupOnSessionDelete'),
          settingsBoolField('releaseOldReads'),
          settingsBoolField('debug'),
        ]);
        this.store = this.form.bind(() => this.projection());
      }
      projection() {
        const out = { ...this.form.shell() };
        for (const name of FIELD_NAMES) out[name] = this.form.field(name);
        return out;
      }
      // The frame reads `useDcpSettings`; the actions are its own callbacks.
      // `browse` is the folder button's handler, injected from registerSettingsCard
      // so the frame stays free of host services.
      inject(browse) { return { hooks: { dcpSettings: this.store }, browse, ...this.form.actions() }; }
      // Commit a value from outside the frame (the folder chooser writes it back).
      edit(name, text) { const a = this.form.actions(); return a.edit(name, text); }
      dispose() { try { this.form.dispose(); } catch (e) {} }
    }

    const FIELD_NAMES = [
      'charThreshold', 'lineThreshold', 'maxPasteBytes', 'readPageTokens', 'saveDir', 'imageMode', 'readPageScope',
      'enableTextToFile', 'smartAutoNaming', 'warnOnSecrets', 'cleanupOnSessionDelete', 'releaseOldReads', 'debug',
    ];

    // A toggle row in DSH's own shape: the label and its hint stack on the left,
    // the host Switch sits on the right edge. `P.Switch` brings the host styling
    // (36x20, brand fill when checked) and follows both themes; the local switch
    // is only the fallback for a deployment without the primitives.
    function DcpSettingsToggle(props) {
      const { state, name, label, hint, disabled } = props;
      const field = state[name] || {};
      const checked = field.text === 'true';
      const set = (on) => { if (!disabled) props.onEdit(name, on ? 'true' : 'false'); };
      const toggle = () => set(!checked);
      const P = PRIMITIVES;
      const text = h('span', { className: 'dcp-settings-row-text', onClick: toggle },
        h('span', { className: 'dcp-settings-row-label' }, label),
        hint ? h('span', { className: 'dcp-settings-row-hint' }, hint) : null);
      return h('div', { className: 'dcp-settings-row' }, text,
        h(P.Switch, { checked, disabled, label, title: hint || label, className: 'dcp-settings-row-switch', onChange: (v) => set(!!v) }));
    }

    function DcpSettingsDirField(props) {
      const { t, disabled, valueField, onBrowse } = props;
      const P = PRIMITIVES;
      const [offset, setOffset] = useState(38);
      useEffect(() => {
        let raf = 0;
        raf = requestAnimationFrame(() => {
          try {
            const box = document.querySelector('div:has(> #dcp-saveDir)');
            const input = document.querySelector('#dcp-saveDir');
            if (!box || !input) return;
            const measured = Math.round(input.getBoundingClientRect().top - box.getBoundingClientRect().top);
            if (measured > 0 && measured !== offset) setOffset(measured);
          } catch (e) { /* the default offset stands */ }
        });
        return () => cancelAnimationFrame(raf);
      }, []);
      const chooser = h(P.Button, {
        variant: 'ghost', size: 'md', disabled, title: t('browseHint'),
        icon: P.IconFolderOpenRegular ? h(P.IconFolderOpenRegular, { size: 16 }) : null,
        onClick: () => { if (onBrowse) onBrowse(); },
      }, t('browse'));
      return h('div', { className: 'dcp-settings-dir' },
        h('div', { className: 'dcp-settings-dir-field' }, valueField('saveDir', t('saveDir'), t('saveDirHint'))),
        h('div', { className: 'dcp-settings-dir-action', style: { marginTop: offset + 'px' } }, chooser));
    }

    function DcpSettingsCard(props) {
      const { t } = props;
      useEffect(() => () => { loadSettings(); }, []); // apply edits when leaving the page
      const state = props.useDcpSettings((s) => s);
      if (props.view === 'summary') return t('summary');
      const P = PRIMITIVES;
      const disabled = !state.writable;
      const field = (name) => state[name] || { text: '', overridden: false, invalid: false };
      const valueField = (name, label, hint) => h(P.SettingsValueField, {
        id: 'dcp-' + name, label, hint,
        overriddenLabel: t('overridden'), resetLabel: t('reset'), invalidLabel: t('invalidValue'),
        numeric: FIELD_NUMERIC[name] === true, disabled,
        ...field(name),
        onEdit: (text) => props.edit(name, text),
        onReset: () => props.resetField(name),
      });
      const toggles = [
        ['enableTextToFile', 'enableTextToFileHint'],
        ['smartAutoNaming', 'smartAutoNamingHint'],
        ['warnOnSecrets', 'warnOnSecretsHint'],
        ['cleanupOnSessionDelete', 'cleanupOnSessionDeleteHint'],
        ['releaseOldReads', 'releaseOldReadsHint'],
        ['debug', 'debugHint'],
      ];
      // Closed sets use DSH's segmented control; the hint follows the choice.
      const choice = (name, values) => {
        const text = String((state[name] || {}).text || '');
        const value = values.indexOf(text) === -1 ? values[0] : text;
        return h('div', { className: 'dcp-settings-row dcp-settings-row-col' },
          h('span', { className: 'dcp-settings-row-label' }, t(name)),
          h(P.SegmentedControl, {
            id: 'dcp-' + name, label: t(name), disabled, value, className: 'dcp-settings-segmented',
            options: values.map((v) => ({ value: v, label: t(name + '.' + v) })),
            onChange: (v) => props.edit(name, v),
          }),
          h('span', { className: 'dcp-settings-row-hint' }, t(name + '.' + value + '.hint')));
      };
      // saveDir keeps the primitives' text field and gains a chooser button: DSH's
      // own directory flow (ui-workspace.pickDirectory), answered by the native or
      // the in-app Miller surface depending on the deployment. The alignment lives
      // in DcpSettingsDirField, which measures the field instead of guessing.
      const dirField = () => h(DcpSettingsDirField, {
        key: 'saveDir', t, disabled, valueField, onBrowse: props.browse,
      });
      return h(P.SettingsForm, {
        labels: settingsLabels(t), state, onSave: props.save, onDiscard: props.discard,
      },
        h('div', { className: 'dcp-settings-toggles' },
          toggles.map(([name, hintName]) => h(DcpSettingsToggle, {
            key: name, t, state, props, name, disabled,
            label: t(name), hint: t(hintName),
            onEdit: (n, v) => props.edit(n, v),
          })),
        ),
        valueField('charThreshold', t('charThreshold'), t('charThresholdHint')),
        valueField('lineThreshold', t('lineThreshold'), t('lineThresholdHint')),
        valueField('readPageTokens', t('readPageTokens'), t('readPageTokensHint')),
        choice('readPageScope', ['staged', 'all']),
        valueField('maxPasteBytes', t('maxPasteBytes'), t('maxPasteBytesHint')),
        dirField(),
        choice('imageMode', ['file-for-non-vision', 'native', 'file-always']),
      );
    }

    const FIELD_NUMERIC = { charThreshold: true, lineThreshold: true, maxPasteBytes: true, readPageTokens: true };

    function registerSettingsCard(ctx, cleanups) {
      if (!PRIMITIVES) {
        console.warn('[dsh-clean-paste] settings card skipped: dsh-client-ui-primitives is not resolvable');
        return null;
      }
      try {
        // Capture the disposer when the locale API offers one: without it an
        // HMR re-apply double-registers and the host logs a duplicate warning.
        const disposeLocale = ctx.locale.register(SETTINGS_NS, SETTINGS_COPY);
        if (typeof disposeLocale === 'function') cleanups.push(disposeLocale);
      } catch (e) { /* already registered */ }
      // The host serves the settings namespace under the BARE profile entry id
      // (the entry-model loader reports "<kind>:<id>"), so prefer a served name
      // that ends with our id and fall back to the patch-declared one.
      const servedNamespace = (fallback) => {
        try {
          const face = typeof ctx.configForms.describe === 'function' ? ctx.configForms.describe() : null;
          const snap = face && typeof face.getSnapshot === 'function' ? face.getSnapshot() : null;
          const list = snap && snap.view && Array.isArray(snap.view.namespaces)
            ? snap.view.namespaces.map((v) => v && v.ns) : [];
          if (list.indexOf(fallback) !== -1) return fallback;
          const prefixed = list.find((ns) => typeof ns === 'string'
            && ns.slice(ns.lastIndexOf(':') + 1) === fallback);
          return prefixed || fallback;
        } catch (e) { return fallback; }
      };
      const ns = servedNamespace(CONFIG_NS);
      let form = null;
      let registered = false;
      // DSH's own directory flow: ui-workspace owns pickDirectory(), answered by
      // the native chooser or the in-app Miller dialog depending on deployment.
      // The picked path is stored as-is; the host resolves it against the session
      // workspace when it stages a file.
      const pickDirectory = async () => {
        let picked = null;
        try {
          const svc = ctx.uiWorkspace;
          if (svc && typeof svc.pickDirectory === 'function') picked = await svc.pickDirectory();
        } catch (e) { picked = null; }
        const path = String(picked || '').replace(/\\/g, '/').replace(/\/+$/, '');
        if (path && form) form.edit('saveDir', path);
      };
      const serve = () => {
        if (registered) return;
        registered = true;
        form = new DcpSettingsForm(ctx.configForms.get(ns));
        cleanups.push(() => form.dispose());
        // The Plugins page declares plugins.bundle.config while it renders, so
        // the inject waits for that declaration and registers the card then.
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: CONFIG_NS, locale: SETTINGS_NS,
          inject: () => form.inject(pickDirectory),
        }, DcpSettingsCard));
      };
      // Ride both triggers once: the settings mirror may start serving the
      // namespace only later, and the slot may be declared before that.
      if (typeof ctx.effect === 'function') {
        ctx.effect(() => {
          if (ctx.configForms && typeof ctx.configForms.whileServed === 'function') {
            ctx.configForms.whileServed([ns], serve);
          }
          serve();
        }, 'dsh-clean-paste: settings card');
      } else {
        serve();
      }
      return form;
    }

    // =================================================================
    return {
      inject: ['slots', 'locale', 'configForms'],
      apply(ctx) {
        HOST_CTX = ctx; // kept for the client-side workspace lookup below
        const cleanups = [];
        // Styles first: every component below renders .dcp- classes that only
        // resolve once this tag is in the document.
        if (typeof ctx.effect === 'function') ctx.effect(injectStyles, 'dsh-clean-paste: styles');
        else cleanups.push(injectStyles());
        // Load settings from the host.
        loadSettings();
        window.addEventListener('focus', loadSettings);
        cleanups.push(() => window.removeEventListener('focus', loadSettings));
        // The Plugins-page configuration form (no-op when the primitives are absent).
        try { registerSettingsCard(ctx, cleanups); } catch (e) { console.warn('[dcp] registerSettingsCard threw: ' + (e && e.message)); }
        // Tile-row strings. Registered under the namespace the dock declares,
        // so props.t resolves; the package locale JSONs carry the same copy
        // under fully-qualified keys for the bundle-level store.
        try {
          reapplySafe('localeTiles', () => ctx.locale.register(TILE_NS, TILE_COPY), cleanups);
        } catch (e) { console.warn('[dcp] locale register threw: ' + (e && e.message)); }

        // Priority -1 puts this in front of DSH's own bar, which DcpBar renders.
        // locale 'conversation' because DSH's component reads its strings from `t`.
        ctx.slots.inject(BAR_SLOT, () => ctx.slots.register({ name: BAR_SLOT, priority: -1, locale: 'conversation' }, DcpBar));

        // Paste guard: receives the official inputActions.setDraft + useInput props.
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left', id: 'dsh-clean-paste-paste-guard', order: 100,
        }, DcpPasteGuard));

        try { registerPanel(ctx, cleanups); } catch (e) { console.warn('[dsh-clean-paste] sidebar tab: ' + (e && e.message)); }

        try { meetMascots(ctx); } catch (e) { console.warn('[dsh-clean-paste] pixel mascots: ' + (e && e.message)); }

        return () => { for (const c of cleanups) { try { c(); } catch {} } };
      },
    };
  },
});
