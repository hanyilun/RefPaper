import { errorMessage } from './error-messages.js';
import { boardURL, language, t } from './i18n.js';

export function installBoardPicker({ jsonRequest, post, flush, notify, browser = null }) {
  const $ = id => document.getElementById(id);
  const dialog = $('boards-dialog');
  const status = $('board-picker-status');
  const list = $('recent-boards');
  const currentId = browser?.id ?? (location.pathname.split('/')[1] === 'b' ? location.pathname.split('/')[2] : 'default');
  let busy = false;
  let activation = null;

  function report(message = '', error = false) {
    status.hidden = !message;
    status.textContent = message;
    status.toggleAttribute('data-error', error);
  }

  function setBusy(value) {
    busy = value;
    $('board-picker-fields').disabled = value;
    $('close-boards').disabled = value;
  }

  function showBoards(boards) {
    list.replaceChildren();
    for (const board of boards) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'archive-entry';
      button.dataset.boardId = board.id;
      button.title = board.path;
      const content = document.createElement('span');
      const name = document.createElement('strong');
      const path = document.createElement('small');
      name.textContent = board.name || t('未命名画板', 'Untitled board');
      path.textContent = board.path;
      content.append(name, path);
      button.append(content);
      if (board.id === currentId) {
        const current = document.createElement('em');
        current.textContent = t('当前画板', 'Current');
        button.setAttribute('aria-current', 'page');
        button.append(current);
      }
      list.append(button);
    }
  }

  $('board-name').onclick = async () => {
    if (dialog.open) return;
    $('new-board-form').reset();
    $('open-board-form').reset();
    list.replaceChildren();
    dialog.showModal();
    report(t('正在读取画板列表…', 'Loading boards…'));
    try {
      const { boards, warning } = await jsonRequest('/api/boards', { cache: 'no-store' });
      showBoards(boards);
      if (!busy) report(errorMessage(warning), Boolean(warning));
    } catch (error) {
      report(error.message, true);
    }
  };

  async function switchBoard(route, body, browse = false) {
    if (busy) return;
    setBusy(true);
    let leaving = false;
    try {
      if (browse) {
        report(t('请在文件窗口选择 board.json。也可以取消后粘贴路径。', 'Choose board.json, or cancel and paste its path.'));
        const { path } = await post('/api/boards/browse', { lang: language });
        if (!path) { report(); return; }
        $('archive-path').value = path;
        body = { path };
      }
      report(t('正在保存当前画板…', 'Saving the current board…'));
      await activation;
      await flush();
      const { id } = await post(route, body);
      if (id === currentId) {
        dialog.close();
        return;
      }
      report(t('正在打开画板…', 'Opening board…'));
      if (browser) location.reload();
      else location.assign(boardURL(id));
      leaving = true;
    } catch (error) {
      report(error.message, true);
    } finally {
      if (!leaving) setBusy(false);
    }
  }

  $('close-boards').onclick = () => dialog.close();
  dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  $('new-board-form').onsubmit = event => {
    event.preventDefault();
    switchBoard('/api/boards', { name: $('new-board-name').value.trim() });
  };
  const archive = $('open-board-form');
  if (browser) {
    archive.innerHTML = `
      <div class="archive-row-head">
        <h3>${t('仅存于此浏览器', 'This browser only')}</h3>
        <button type="submit" class="subtle-btn" id="backup-board" aria-describedby="backup-hint">
          ${t('下载画板存档 ZIP', 'Back up board (ZIP)')}
        </button>
      </div>
      <p id="backup-hint">${t(
        '清除网站数据会删除这些画板。存档包含当前画板和资料库的所有原图。解压后，用本地版打开 board.json 即可继续编辑。',
        'Clearing site data deletes these boards. The ZIP includes this board and all originals in its library. Unzip it and open board.json in the local app to keep editing.'
      )}</p>`;
    archive.onsubmit = async event => {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      report(t('正在打包画板和原图…', 'Preparing board and originals…'));
      try {
        await activation;
        await flush();
        const [{ board, entries }, { makeZip }, { download }] = await Promise.all([
          browser.backup(), import('./zip.js'), import('./export-board.js'),
        ]);
        const title = Array.from(board.settings.name).slice(0, 56).join('')
          .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '');
        download(await makeZip(entries), 'RefPaper' + (title ? '-' + title : '') + '.zip');
        report(t('画板存档已开始下载。', 'Board download started.'));
      } catch (error) {
        report(errorMessage(error.message), true);
      } finally {
        setBusy(false);
      }
    };
  } else {
    archive.onsubmit = event => {
      event.preventDefault();
      switchBoard('/api/boards/open', { path: $('archive-path').value.trim() });
    };
    $('browse-board').onclick = () => switchBoard('/api/boards/open', {}, true);
  }
  list.onclick = event => {
    const row = event.target.closest('[data-board-id]');
    if (row) switchBoard('/api/boards/open', { id: row.dataset.boardId });
  };

  // The CLI or the browser's last-opened record follows the active tab.
  // Pending writes keep their tab's own board as the target.
  function activateVisibleBoard() {
    if (busy || activation || document.hidden || !document.hasFocus()) return;
    activation = post('/api/boards/open', { id: currentId }).catch(notify).finally(() => { activation = null; });
  }
  window.addEventListener('focus', activateVisibleBoard);
  document.addEventListener('visibilitychange', activateVisibleBoard);
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      setBusy(false);
      if (dialog.open) dialog.close();
    }
    activateVisibleBoard();
  });
}
