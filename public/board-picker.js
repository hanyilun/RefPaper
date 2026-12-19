import { errorMessage } from './error-messages.js';
import { boardURL, language, t } from './i18n.js';

export function installBoardPicker({ jsonRequest, post, flush, notify }) {
  const $ = id => document.getElementById(id);
  const dialog = $('boards-dialog');
  const status = $('board-picker-status');
  const list = $('recent-boards');
  const currentId = location.pathname.split('/')[1] === 'b' ? location.pathname.split('/')[2] : 'default';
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
      location.assign(boardURL(id));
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
  $('open-board-form').onsubmit = event => {
    event.preventDefault();
    switchBoard('/api/boards/open', { path: $('archive-path').value.trim() });
  };
  $('browse-board').onclick = () => switchBoard('/api/boards/open', {}, true);
  list.onclick = event => {
    const row = event.target.closest('[data-board-id]');
    if (row) switchBoard('/api/boards/open', { id: row.dataset.boardId });
  };

  // The CLI follows the board the user returns to. Every board operation itself
  // uses its tab's URL, including delayed writes from a previously focused tab.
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
