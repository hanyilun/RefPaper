import {
  blankBoard, applyOperation, imageFormat, imageType, maxImageBytes, createAssetMetadata, addAssetMetadata,
} from './board-model.js';
import { errorMessage } from './error-messages.js';
import { t } from './i18n.js';

const namespace = 'refpaper:' + new URL('.', import.meta.url).pathname;
const activeKey = namespace + ':active';
const result = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

function failure(error) {
  if (error?.name === 'QuotaExceededError') return new Error(t(
    '浏览器空间不足，本次更改未保存。请先下载存档并释放空间。',
    'Browser storage is full. This change was not saved. Back up the board and free some space.'
  ));
  return new Error(errorMessage(error?.message) || t('浏览器存储不可用', 'Browser storage unavailable'));
}

// Keep a whole operation in one IndexedDB transaction, including cleanup of
// unreferenced blobs. Only await IndexedDB requests while a transaction is open.
async function transact(db, write, work) {
  const tx = db.transaction(['boards', 'images'], write ? 'readwrite' : 'readonly');
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error);
  });
  try {
    const value = await work(tx.objectStore('boards'), tx.objectStore('images'));
    await done;
    return value;
  } catch (error) {
    try { tx.abort(); } catch { /* A failed request already aborted the transaction. */ }
    await done.catch(() => {});
    throw failure(tx.error ?? error);
  }
}

function remember(id) {
  sessionStorage.setItem(activeKey, id);
  localStorage.setItem(activeKey, id);
}

function record(id, board) {
  return { id, board, modified: Date.now() };
}

// Only an explicit demo link opens the sample. Reopening it preserves edits.
async function openExample(db) {
  const id = 'night-shift';
  if (await transact(db, false, boards => result(boards.count(id)))) return id;
  const get = async file => {
    const response = await fetch(new URL('./night-shift/' + file, import.meta.url));
    if (!response.ok) throw new Error('Example unavailable');
    return response;
  };
  const board = await (await get('example.json')).json();
  const originals = await Promise.all(board.assets.map(async asset => {
    const response = await get(encodeURIComponent(asset.name.toLowerCase()) + '.jpg');
    const data = await response.blob();
    if (data.type !== 'image/jpeg') throw new Error('Invalid example image');
    return data;
  }));
  await transact(db, true, async (boards, images) => {
    if (await result(boards.count(id))) return;
    board.assets.forEach((asset, index) => images.add(originals[index], [id, asset.id]));
    boards.add(record(id, board));
  });
  return id;
}

export async function openBrowserStore() {
  const request = indexedDB.open(namespace, 1);
  request.onupgradeneeded = () => {
    request.result.createObjectStore('boards', { keyPath: 'id' });
    request.result.createObjectStore('images');
  };
  const db = await result(request);
  db.onversionchange = () => db.close();
  const url = new URL(location.href);
  const example = url.searchParams.get('demo') === 'night-shift';
  let wanted = sessionStorage.getItem(activeKey) || localStorage.getItem(activeKey);
  if (example) {
    wanted = await openExample(db);
    url.searchParams.delete('demo');
    history.replaceState(history.state, '', url);
  }
  const id = await transact(db, true, async boards => {
    if (wanted && await result(boards.count(wanted))) return wanted;
    const recent = await result(boards.getAll());
    if (recent.length) return recent.sort((a, b) => b.modified - a.modified)[0].id;
    const first = crypto.randomUUID();
    boards.add(record(first, blankBoard()));
    return first;
  });
  remember(id);
  const updates = typeof BroadcastChannel === 'function' ? new BroadcastChannel(namespace + ':' + id) : null;
  const urls = new Map();

  async function change(edit) {
    const state = await transact(db, true, async (boards, images) => {
      const { board } = await result(boards.get(id));
      const before = board.assets.map(a => a.id);
      edit(board, images);
      if (before.length > board.assets.length) {
        const keep = new Set(board.assets.map(a => a.id));
        for (const key of before) if (!keep.has(key)) images.delete([id, key]);
      }
      board.revision++;
      boards.put(record(id, board));
      return board;
    });
    updates?.postMessage(state.revision);
    return state;
  }

  // A page can be dismissed before a debounced title or camera save. Keep
  // just those pending fields until their IndexedDB write has committed.
  const draftPrefix = namespace + ':exit:' + id + ':';
  async function recover(key, op) {
    await change(board => {
      if (op.type === 'pool.patch' && !board.pools.some(p => p.id === op.id)) return;
      applyOperation(board, op);
    });
    localStorage.removeItem(key);
  }
  for (const key of Object.keys(localStorage).filter(k => k.startsWith(draftPrefix))) {
    const text = localStorage.getItem(key);
    if (text) await recover(key, JSON.parse(text));
  }

  // Object URLs are per document. Persist canonical asset paths for the desktop
  // archive and load only new blobs while moving or annotating cards.
  let lastRevision = -1;
  async function view() {
    const { board, missing } = await transact(db, false, async (boards, images) => {
      const { board } = await result(boards.get(id));
      const missing = new Map();
      await Promise.all(board.assets.filter(a => !urls.has(a.id)).map(async a => {
        missing.set(a.id, await result(images.get([id, a.id])));
      }));
      return { board, missing };
    });
    if (board.revision < lastRevision) return view();
    lastRevision = board.revision;
    for (const [key, blob] of missing) {
      if (!blob) throw new Error(t('缺少原图，请检查浏览器存储。', 'An original image is missing from browser storage.'));
      if (!urls.has(key)) urls.set(key, URL.createObjectURL(blob));
    }
    const keep = new Set(board.assets.map(a => a.id));
    for (const [key, url] of urls) {
      if (keep.has(key)) continue;
      URL.revokeObjectURL(url);
      urls.delete(key);
    }
    for (const asset of board.assets) {
      asset.format = asset.url.split('.').pop();
      asset.url = urls.get(asset.id);
    }
    return board;
  }

  async function saveImage(payload) {
    const { blob } = payload;
    if (!blob?.size || blob.size > maxImageBytes) throw new Error(errorMessage('图片为空或超过 32 MB'));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const key = Array.from(hash, n => n.toString(16).padStart(2, '0')).join('');
    const format = imageFormat(bytes);
    const asset = createAssetMetadata(payload, key, format);
    const updated = await change((board, images) => {
      if (!board.assets.some(a => a.id === key)) images.put(blob.slice(0, blob.size, imageType(format)), [id, key]);
      addAssetMetadata(board, asset);
    });
    return updated.assets.find(a => a.id === key);
  }

  async function list() {
    const rows = await transact(db, false, boards => result(boards.getAll()));
    const boards = rows.sort((a, b) => b.modified - a.modified).map(({ id, board }) => {
      const n = board.cards.length;
      return { id, name: board.settings.name, path: t(
        board.pools.length + ' 个参考组 · ' + n + ' 张图',
        board.pools.length + ' group' + (board.pools.length === 1 ? '' : 's') + ' · ' + n + (n === 1 ? ' image' : ' images')
      ) };
    });
    return { activeId: id, boards };
  }

  function backup() {
    return transact(db, false, async (boards, images) => {
      const { board } = await result(boards.get(id));
      const entries = await Promise.all(board.assets.map(async asset => {
        const blob = await result(images.get([id, asset.id]));
        if (!blob) throw new Error(t('缺少原图，存档未导出。', 'An original is missing. Backup stopped.'));
        return { name: asset.url.slice(1), blob };
      }));
      entries.unshift({ name: 'board.json', blob: new Blob([JSON.stringify(board, null, 2)], { type: 'application/json' }) });
      return { board, entries };
    });
  }

  return {
    id, backup, example,
    onExit(op) {
      const key = draftPrefix + crypto.randomUUID();
      try { localStorage.setItem(key, JSON.stringify(op)); } catch { /* Still attempt the transaction. */ }
      recover(key, op).catch(() => {});
    },
    subscribe(refresh) {
      if (updates) updates.onmessage = ({ data }) => { if (data > lastRevision) refresh(); };
      window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
      window.addEventListener('focus', refresh);
    },
    async request(path, payload) {
      try {
        switch (path) {
          case 'api/board': return await view();
          case 'api/op':
            await change(board => applyOperation(board, payload));
            return await view();
          case 'api/assets': return await saveImage(payload);
          case '/api/boards': {
            if (!payload) return await list();
            const next = crypto.randomUUID();
            await transact(db, true, boards => boards.add(record(next, blankBoard(payload.name.trim()))));
            remember(next);
            return { id: next };
          }
          case '/api/boards/open':
            if (!await transact(db, false, boards => result(boards.count(payload.id)))) {
              throw new Error(t('找不到这张画板。', 'Board not found.'));
            }
            remember(payload.id);
            return { id: payload.id };
          default: throw new Error(t('此功能需使用本地版。', 'This feature requires the desktop version.'));
        }
      } catch (error) { throw failure(error); }
    },
  };
}
