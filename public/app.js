import { browserMode } from './runtime.js';
import { errorMessage } from './error-messages.js';
import { localizeShell, switchLanguage, t } from './i18n.js';
import { createCanvas } from './canvas.js';
import { createObjectEditor, escapeHTML as esc } from './inspector.js';
import { captureTransfer, importBlob, importWeb } from './imports.js';
import { acceptImageDrop } from './drop-effect.js';
import { icon, installIcons } from './icons.js';
import { installBoardPicker } from './board-picker.js';
import { bindBoardSettings } from './board-settings.js';
import { annotationLabels, captionFor, referenceLabels } from './reference-files.js';
import { manualFrame, POOL_HEADER, POOL_PADDING } from './pool-layout.mjs';
import { initialPhotoSize } from './photo-size.mjs';
import { allAspects, aspectLabel, boardCustomAspects } from './lenses.js';
import { installVocabulary } from './vocabulary-editor.js';
import { createCatalog } from './catalog.js';
import { installDesk } from './desk.js';
import { createProofs, boardPrints } from './proofs.js';
import { mountLightTable } from './light-table.js';
import { closeTagDrawer } from './card-tags.js';
import { createDescriptionEditor } from './group-description.js';
import { noteOwner } from './group-notes.mjs';

const $ = (id) => document.getElementById(id);
let board = null,
  canvas,
  assetKey = '';
let vocabularyKey;
const pendingWrites = new Set(), pendingImports = new Set();
let toastTimer,
  connected = false,
  loading = false,
  refreshAgain = false;
let pickTarget = null,
  opTail = Promise.resolve();
localizeShell();
installIcons();
let browser = null;
if (browserMode) {
  try {
    const { openBrowserStore } = await import('./browser-store.js');
    browser = await openBrowserStore();
  } catch (error) {
    const status = $('sync-alert');
    status.hidden = false;
    status.dataset.state = 'error';
    status.textContent = new URL(location.href).searchParams.has('demo')
      ? t('示例载入失败。请检查网络和网站存储权限，再刷新页面。', 'Could not load the example. Check the network and site storage, then reload.')
      : t('无法打开画板。请允许浏览器保存网站数据，再刷新页面。',
      'Cannot open the board. Allow site storage in this browser and reload.');
    throw error;
  }
}
const settings = bindBoardSettings({
  browser,
  fields: { name: $('field-board-name'), goal: $('field-goal'), direction: $('field-direction'), constraints: $('field-constraints') },
  write: patch => mutate('settings.patch', { patch }),
  changed: () => {
    if (board) settings.render(board.settings);
    syncStatus();
  },
  onError: notify,
});
function notify(message) {
  $('toast').textContent = message instanceof Error ? message.message : String(message);
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 4500);
}
function syncStatus() {
  const el = $('sync');
  const busy = pendingWrites.size || pendingImports.size || settings.dirty || canvas?.namesDirty;
  const error = settings.failed ? t('画板设置尚未保存', 'Unsaved board settings') : canvas?.nameSaveFailed ? t('参考组名称尚未保存', 'Unsaved group name') : '';
  el.dataset.state = !connected || error ? 'error' : busy ? 'busy' : 'ok';
  el.textContent = error || (!connected
    ? t('正在连接', 'Connecting…')
    : pendingImports.size
      ? t('正在导入图片…', 'Importing images…')
      : busy
        ? t('保存中', 'Saving…')
        : browser ? t('已保存到此浏览器', 'Saved in this browser') : t('已保存到本机', 'Saved locally'));
  // Keep routine saves in the board picker. Imports and failures stay visible on the desk.
  const notice = $('sync-alert');
  notice.hidden = el.dataset.state !== 'error' && !pendingImports.size;
  notice.dataset.state = el.dataset.state;
  const message = notice.hidden ? '' : el.textContent;
  if (notice.textContent !== message) notice.textContent = message;
}
async function jsonRequest(url, options = {}) {
  if (browser) return browser.request(url);
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(errorMessage((await res.json().catch(() => ({}))).error) || t('请求失败，请重试。', 'Request failed. Try again.'));
  return res.json();
}
const post = (url, payload) => browser ? browser.request(url, payload) :
  jsonRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
function accept(next) {
  if (!next || (board && next.revision < board.revision)) return;
  const firstLoad = !board;
  board = next;
  settings.render(board.settings);
  catalog.render(board);
  if (firstLoad) desk.layout();
  canvas.render(board);
  if (firstLoad && browser?.example) canvas.fit();
  $('light-table').disabled = !board.cards.length;
  $('proof-mode').disabled = !board.cards.length && !board.annotations?.some(note => note.adopted);
  if (firstLoad && location.hash) setMode(routeMode());
  else if ($('proof-mode').disabled && inProofs()) setMode('board');
  else if (inProofs()) proofs.render(board);
  $('board-name').querySelector('span').textContent = board.settings.name || t('未命名画板', 'Untitled board');
  document.title = (board.settings.name || t('未命名画板', 'Untitled board')) + ' · RefPaper';
  $('board-count').textContent = t(
    board.pools.length + ' 个参考组 · ' + board.cards.length + ' 张图',
    `${board.pools.length} group${board.pools.length === 1 ? '' : 's'} · ${board.cards.length} image${board.cards.length === 1 ? '' : 's'}`
  );
  const items = selectedItems();
  const count = items.length;
  $('selection-actions').hidden = count < 2 || !onCanvas();
  $('selection-note').hidden = count < 2 || items.some(item => item.kind !== 'card');
  $('selection-description').hidden = items.filter(i => i.kind === 'card').length < 2;
  $('selection-count').textContent = t('已选 ' + count + ' 项', count + ' selected');
  $('empty-actions').hidden = board.pools.length > 0;
  renderLibrary();
  const customAspects = boardCustomAspects(board);
  const key = JSON.stringify(customAspects);
  if (key !== vocabularyKey) {
    vocabularyKey = key;
    $('board-custom-aspects').replaceChildren(...[...allAspects, ...customAspects].map(aspect => {
      const option = document.createElement('option');
      option.value = aspectLabel(aspect);
      option.dataset.aspect = aspect;
      return option;
    }));
  }
  objectEditor.render(board);
}
function track(task, pending) {
  pending.add(task);
  syncStatus();
  return task.finally(() => {
    pending.delete(task);
    syncStatus();
  });
}
function mutate(type, fields = {}) {
  const task = opTail.then(async () => {
    const data = await post('api/op', { ...fields, type });
    accept(data);
    return data;
  });
  opTail = task.catch(() => {});
  return track(task, pendingWrites);
}
async function refresh() {
  if (loading) {
    refreshAgain = true;
    return;
  }
  loading = true;
  try {
    do {
      refreshAgain = false;
      accept(await jsonRequest('api/board', { cache: 'no-store' }));
    } while (refreshAgain);
  } catch (err) {
    notify(err);
  } finally {
    loading = false;
  }
}
async function select(kind, id) {
  if (!board) return;
  if (pendingWrites.size || selectedItems().length !== 1 || board.selection?.id !== id || board.selection?.kind !== kind) {
    await mutate('select', { kind, id });
  }
}
function selectedItems() {
  return board?.selectionItems ?? (board?.selection ? [board.selection] : []);
}
function selectMany(items) {
  if (items.length === 1) return select(items[0].kind, items[0].id);
  if (!pendingWrites.size && !items.length && !selectedItems().length) return;
  return mutate('select.many', { items });
}
async function removeItems(items) {
  if (!items.length) return;
  const pools = new Set(items.filter(i => i.kind === 'pool').map(i => i.id));
  const cards = new Set(items.filter(i => i.kind === 'card').map(i => i.id));
  for (const card of board.cards) if (pools.has(card.poolId)) cards.add(card.id);
  if (pools.size) {
    const lost = board.annotations.filter(note => pools.has(noteOwner(board, note)) &&
      note.cardIds.every(id => cards.has(id))).length;
    const groups = board.pools.filter(group => pools.has(group.id));
    const title = groups[0].title || t('未命名组', 'Untitled group');
    const groupName = groups.length === 1
      ? t('参考组「' + title + '」', 'group “' + title + '”')
      : t(pools.size + ' 个参考组', pools.size + ' groups');
    const prompt = cards.size
      ? t('删除' + groupName + '和 ' + cards.size + ' 张卡片？这些卡片的取舍和备注也会移除。',
          `Delete ${groupName} and ${cards.size} card${cards.size === 1 ? '' : 's'}, including their choices and notes?`)
      : t('删除' + groupName + '？', 'Delete ' + groupName + '?');
    const noteWarning = t('其中 ' + lost + ' 条组说明也会一并删除。', ` This also deletes ${lost} group note${lost === 1 ? '' : 's'}.`);
    if (!window.confirm(prompt + (lost ? noteWarning : ''))) return;
  }
  await mutate('items.remove', { items });
}
function safe(fn) {
  return (...args) =>
    Promise.resolve()
      .then(() => fn(...args))
      .catch(notify);
}
const objectEditor = createObjectEditor({ el: $('object-editor'), mutate, error: notify });
const vocabulary = installVocabulary({
  onCatalog: () => setMode('catalog'),
  getBoard: () => board, mutate,
  beforeOpen() { closeTagDrawer(); objectEditor.close(); $('context-menu').hidden = true; },
});
const descriptions = createDescriptionEditor({
  getBoard: () => board, mutate,
  beforeOpen() { closeTagDrawer(); objectEditor.close(); $('context-menu').hidden = true; },
  locate: (poolId, last) => canvas.showDescription(poolId, last),
});
function describeSelection() {
  const ids = canvas.selectedItems.filter(i => i.kind === 'card').map(i => i.id);
  descriptions.open({ poolId: noteOwner(board, { cardIds: ids }), ids });
}
let editRequest = 0;
const editObject = safe(async (kind, id, mode, anchor) => {
  const request = ++editRequest;
  if (selectedItems().length !== 1 || board?.selection?.kind !== kind || board.selection.id !== id) {
    await select(kind, id);
  }
  if (request !== editRequest || board?.selection?.id !== id) return;
  const target = anchor?.isConnected ? anchor : canvas.getAnchor(kind, id, mode);
  if (target) objectEditor.open({ kind, id, mode, anchor: target });
});
const desk = installDesk({
  boardKey: browser ? 'browser:' + browser.id : null,
  onLayout: () => canvas?.recenterInitial?.(),
  beforeDrag() { closeTagDrawer(); objectEditor.close(); $('context-menu').hidden = true; },
});
canvas = createCanvas({
  browser,
  getWorkspace: desk.workspace,
  viewport: $('viewport'),
  mutate,
  onSelect: select,
  onSelectMany: selectMany,
  onFiles: receive,
  onError: notify,
  onSaveState: syncStatus,
  onView: (v) => {
    $('zoom-value').textContent = Math.round(v.zoom * 100) + '%';
    objectEditor.reposition();
  },
  onEdit: editObject,
  onAddAspect: vocabulary.open,
  onDescribe: descriptions.open,
  onRemovePool: id => removeItems([{ kind: 'pool', id }]),
  onCardMenu: openCardMenu,
});

const inProofs = () => !$('proofs').hidden;
const onCanvas = () => !$('viewport').inert;
const routeMode = () => location.hash === '#vocabulary' ? 'catalog' : location.hash === '#proofs' ? 'proofs' : 'board';
const table = mountLightTable({
  beforeOpen() { closeTagDrawer(); objectEditor.close(); },
  getItems: id => ({
    items: boardPrints(board),
    labels: annotationLabels(board.cards, board.pools),
    selectedIds: id ? [id] : canvas.selectedItems.filter(s => s.kind === 'card').map(s => s.id),
  }),
});
const proofs = createProofs($('proofs'), {
  inspect: id => table.open(id),
  toggle: canvas.togglePrint,
  locate: locateCard,
});
function locateCard(id) {
  setMode('board');
  canvas.showCard(id);
}
const openCatalog = word => setMode('catalog', word);
const catalog = createCatalog({
  getBoard: () => board, mutate, onError:notify,
  onBoard: () => setMode('board'), onCatalog:openCatalog, onView: id => table.open(id),
  onLocate:locateCard, onGroup(id) { setMode('board'); canvas.showGroup(id); },
});
function setMode(mode, word) {
  if (!board || canvas.dragging || desk.dragging) return;
  if (mode === 'proofs' && $('proof-mode').disabled) mode = 'board';
  closeTagDrawer();
  objectEditor.close();
  catalog.resetPreview();
  $('context-menu').hidden = true;
  $('viewport').inert = mode !== 'board';
  $('proofs').hidden = mode !== 'proofs';
  $('catalog').hidden = mode !== 'catalog';
  if (mode === 'board') desk.layout();
  $('selection-actions').hidden = mode !== 'board' || selectedItems().length < 2;
  $('proof-mode').setAttribute('aria-pressed', String(mode === 'proofs'));
  $('edit-mode').setAttribute('aria-pressed', String(mode === 'board'));
  $('vocabulary').setAttribute('aria-pressed', String(mode === 'catalog'));
  const hash = { proofs:'#proofs', catalog:'#vocabulary', board:'' }[mode];
  if (location.hash !== hash) history.replaceState(history.state, '', location.pathname + location.search + hash);
  if (mode === 'proofs') proofs.render(board);
  if (mode === 'catalog') catalog.open(word);
  $(mode === 'board' ? 'viewport' : mode).focus({ preventScroll: true });
}
$('edit-mode').onclick = () => setMode('board');
$('proof-mode').onclick = () => setMode('proofs');
$('vocabulary').onclick = () => openCatalog();
$('light-table').onclick = () => table.open();
window.addEventListener('hashchange', () => setMode(routeMode()));

function tile(item, number) {
  const id = esc(item.id), name = esc(item.name);
  const caption = captionFor(item.name, number);
  const index = number ? '<span class="asset-number">' + esc(number) + '</span>' : '';
  const title = caption && !number ? '<span class="asset-title">' + esc(caption) + '</span>' : '';
  const label = t('从资料库移除「' + name + '」', 'Remove “' + name + '” from the library');
  const remove = '<button type="button" class="asset-remove" data-remove-asset="' + id +
    '" title="' + label + '" aria-label="' + label + '">' + icon('close') + '</button>';
  return '<div class="asset-entry"><div class="asset-tile" draggable="true" tabindex="-1" data-asset="' +
    id + '" title="' + name + t(' · 拖入参考组', ' · Drag into a group') + '"><span class="asset-photo"><img src="' +
    esc(item.url) + '" alt="' + name + '" draggable="false" loading="lazy">' + index + '</span>' +
    title + '</div>' + remove + '</div>';
}
function renderLibrary(force = false) {
  if (!board) return;
  const q = $('asset-search').value.trim().toLocaleLowerCase();
  const savedAssets = board.assets.filter(asset => asset.inLibrary !== false);
  const labels = referenceLabels(board.cards);
  const sig = JSON.stringify([savedAssets.map(({ id, name, url }) => [id, name, url, labels.get(id)]), q]);
  const grid = $('asset-grid');
  if (force || assetKey !== sig) {
    assetKey = sig;
    $('asset-count').textContent = String(savedAssets.length);
    const items = savedAssets.filter(a => a.name.toLocaleLowerCase().includes(q) || labels.get(a.id)?.includes(q)).reverse();
    grid.innerHTML = items.length
      ? '<div class="lib-grid">' + items.map(a => tile(a, labels.get(a.id))).join('') + '</div>'
      : q ? '<div class="lib-empty">' + icon('image') + t('没有匹配的图片', 'No matching images') + '</div>'
      : '<div class="lib-empty lib-invite">' + t('拖入图片收藏', 'Drop images to collect them') + '</div>';
  }
  // Mark the originals without rebuilding the thumbnails during a selection.
  const cards = new Set(selectedItems().filter(i => i.kind === 'card').map(i => i.id));
  const originals = new Set(board.cards.filter(c => cards.has(c.id)).map(c => c.assetId));
  for (const tile of grid.querySelectorAll('[data-asset]')) {
    tile.classList.toggle('is-referenced', originals.has(tile.dataset.asset));
  }
}
function currentTarget() {
  return canvas.getDropTarget();
}
function chooseFiles(poolId, point) {
  pickTarget = { poolId, point };
  $('files').value = '';
  $('files').click();
}
function handlePayload(payload, poolId, point) {
  return track(importToBoard(payload, poolId, point), pendingImports);
}
async function importToBoard(payload, poolId, point) {
  if (!board) throw new Error(t('画板正在加载，请稍后再试。', 'The board is loading. Try again shortly.'));
  const target = board.pools.find(pool => pool.id === poolId);
  // Capture the drop before decoding/downloading files. The group's fitted
  // edges may move while another tab adds a card, but its manual frame is stable.
  let drop = null;
  if (target && point && !point.auto) {
    const base = manualFrame(target);
    drop = { x: point.x + target.x - base.x, y: point.y + target.y - base.y };
  }
  const imported = [];
  const errors = [];
  if (payload.assetId) {
    const asset = board.assets.find(a => a.id === payload.assetId && a.inLibrary !== false);
    if (!asset) throw new Error(t('资料库里找不到这张图。', 'Image not found in the library.'));
    imported.push(asset);
  } else if (payload.files?.length) {
    for (const f of payload.files) {
      try {
        imported.push(await importBlob(f, f.name, '', post));
      } catch (err) {
        errors.push(err.message);
      }
    }
  } else if (payload.url) {
    imported.push(await importWeb(payload.url, payload.name, post, payload.fallbackUrls, payload.fallbackFile));
  } else throw new Error(t('请拖入图片文件，或从网页复制图片后按 Ctrl+V 粘贴。', 'Drop an image file, or copy an image and press Ctrl+V.'));
  if (!imported.length) throw new Error(errors[0] || t('没有可导入的图片。', 'No images to import.'));
  if (!poolId && Number.isFinite(point?.worldX)) {
    const id = 'pool-' + crypto.randomUUID();
    const inset = { x: 24, y: POOL_PADDING };
    await mutate('pool.add', {
      id,
      parentId: point.parentId ?? null,
      title: '',
      x: Math.round(point.worldX - inset.x),
      y: Math.round(point.worldY - POOL_HEADER - inset.y),
    });
    poolId = id;
    drop = inset;
  }
  if (poolId) {
    const items = imported.map(asset => ({
      id: 'card-' + crypto.randomUUID(), assetId: asset.id, ...initialPhotoSize(asset),
    }));
    await mutate('cards.add', { poolId, items, drop, selectLast: true });
  } else await refresh();
  if (errors.length) notify(t('已导入 ' + imported.length + ' 张。', 'Imported ' + imported.length + '. ') + errors[0]);
}
function receive(input, poolId, point) {
  if (!input) {
    chooseFiles(poolId, point);
    return;
  }
  const payload = input.captured ? input : captureTransfer(input);
  return handlePayload(payload, poolId, point);
}
$('files').addEventListener('change', (e) => {
  const files = Array.from(e.target.files),
    dest = pickTarget;
  pickTarget = null;
  if (files.length && dest) receive(files, dest.poolId, dest.point).catch(notify);
});
$('import-assets').onclick = () => chooseFiles(null, null);
$('asset-search').oninput = () => renderLibrary();

// Trace the original across placements while browsing. No selection or board writes.
let traced = [];
function clearTrace() {
  for (const el of traced) el.classList.remove('is-related');
  traced = [];
}
const workbench = document.querySelector('.layout');
const printSelector = '[data-asset], [data-original]';
workbench.addEventListener('pointerover', e => {
  const entry = e.target.closest(printSelector);
  if (!entry || entry.contains(e.relatedTarget) || e.buttons || e.pointerType === 'touch') return;
  const original = entry.dataset.asset ?? entry.dataset.original;
  for (const el of workbench.querySelectorAll(printSelector)) {
    if (el === entry || original !== (el.dataset.original ?? el.dataset.asset)) continue;
    el.classList.add('is-related');
    traced.push(el);
  }
});
workbench.addEventListener('pointerout', e => {
  const entry = e.target.closest(printSelector);
  if (entry && !entry.contains(e.relatedTarget)) clearTrace();
});
workbench.addEventListener('pointerdown', clearTrace);
window.addEventListener('blur', clearTrace);
$('library').addEventListener('dragstart', (ev) => {
  const item = ev.target.closest('[data-asset]');
  if (!item) return;
  if (!onCanvas()) setMode('board');
  ev.dataTransfer.setData('application/x-mdb-asset', item.dataset.asset);
  ev.dataTransfer.setData('text/plain', item.querySelector('img').alt);
  ev.dataTransfer.effectAllowed = 'copy';
});
$('asset-grid').addEventListener('click', async (ev) => {
  const remove = ev.target.closest('[data-remove-asset]');
  if (!remove || remove.disabled) return;
  const id = remove.dataset.removeAsset;
  const asset = board.assets.find(item => item.id === id);
  if (!asset || asset.inLibrary === false) return;
  if (!board.cards.some(card => card.assetId === id)) {
    if (!window.confirm(t('移除「' + asset.name + '」？这会删除资料库里的图片副本，此操作无法撤销。', 'Remove “' + asset.name + '” from the library? This cannot be undone.'))) return;
  }
  const tileFocused = document.activeElement === remove.previousElementSibling;
  const focused = document.activeElement === remove || tileFocused;
  const buttons = Array.from($('asset-grid').querySelectorAll('[data-remove-asset]'));
  const index = buttons.indexOf(remove);
  remove.disabled = true;
  try {
    const next = await mutate('asset.remove', { id });
    const uses = next.cards.filter(card => card.assetId === id).length;
    notify(uses ? t('已从资料库移除，画板上的 ' + uses + ' 张卡片及备注仍保留。', 'Removed from the library. Cards and notes are unchanged.') : t('已从资料库移除。', 'Removed from the library.'));
    if (focused && document.activeElement === document.body) {
      const remaining = $('asset-grid').querySelectorAll('[data-remove-asset]');
      const adjacent = remaining[Math.min(index, remaining.length - 1)];
      const target = tileFocused ? adjacent?.previousElementSibling : adjacent;
      (target ?? $('import-assets')).focus({ preventScroll: true });
    }
  } catch (error) {
    remove.disabled = false;
    notify(error);
  }
});
$('library').addEventListener('keydown', ev => {
  if (ev.key !== 'Delete') return;
  ev.stopPropagation();
  const entry = ev.target.closest('.asset-entry');
  const remove = entry?.querySelector('[data-remove-asset]');
  if (!remove || ev.repeat || ev.ctrlKey || ev.altKey || ev.metaKey) return;
  ev.preventDefault();
  remove.click();
});
$('library').addEventListener('dragover', (e) => {
  $('library').classList.toggle('drop-active', acceptImageDrop(e));
});
$('library').addEventListener('dragleave', (e) => {
  if (!$('library').contains(e.relatedTarget)) $('library').classList.remove('drop-active');
});
$('library').addEventListener('drop', (e) => {
  e.preventDefault();
  $('library').classList.remove('drop-active');
  receive(e.dataTransfer, null, null).catch(notify);
});
document.addEventListener('dragover', (e) => e.preventDefault());
for (const surface of [$('proofs'), $('catalog')]) {
  surface.addEventListener('dragenter', () => setMode('board'));
}
document.addEventListener('drop', (e) => e.preventDefault());
document.addEventListener('paste', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if (e.target.closest('input,textarea,[contenteditable=true]')) return;
  const input = captureTransfer(e.clipboardData, { preferFiles: true });
  if (!input.files?.length && !input.url) return;
  e.preventDefault();
  if (!onCanvas()) setMode('board');
  const dest = currentTarget();
  handlePayload(input, dest.poolId, dest.point).catch(notify);
});

async function flushBoard() {
  await settings.flush();
  await canvas.flushGroupNames();
  await canvas.flushCamera();
  await catalog.flush();
  while (pendingWrites.size || pendingImports.size) {
    await Promise.all([...pendingWrites, ...pendingImports]);
  }
}

installBoardPicker({ browser, jsonRequest, post, notify, flush: flushBoard });
$('language').onclick = safe(async () => {
  await flushBoard();
  switchLanguage();
});
$('export-board').onclick = safe(async () => {
  await flushBoard();
  const [{ exportBoardDialog }, snapshot] = await Promise.all([
    import('./export-board.js'),
    jsonRequest('api/board', { cache: 'no-store' }),
  ]);
  exportBoardDialog(snapshot);
});
$('new-images').onclick = () => {
  const t = currentTarget();
  chooseFiles(t.poolId, {...t.point, auto:true});
};
$('selection-delete').onclick = safe(() => removeItems(selectedItems()));
$('selection-description').onclick = describeSelection;
function openBatchNotes(items, anchor) {
  if (items.length > 1 && items.every(item => item.kind === 'card'))
    objectEditor.open({ mode: 'batch-notes', anchor, items });
}
$('selection-note').onclick = () => openBatchNotes(selectedItems(), $('selection-note'));
$('new-group').onclick = safe(() => canvas.newChild(null));
$('desk-reset').onclick = () => {
  $('boards-dialog').close();
  if (!onCanvas()) setMode('board');
  desk.reset();
};
$('zoom-in').onclick = () => canvas.zoomBy(1.2);
$('zoom-out').onclick = () => canvas.zoomBy(1 / 1.2);
$('zoom-fit').onclick = () => canvas.fit();
$('zoom-value').onclick = () => canvas.resetView();
function openCardMenu(id, x, y) {
  if (!board) return;
  const kind = 'card';
  objectEditor.close();
  const items = selectedItems();
  const multi = items.length > 1 && items.some(i => i.kind === kind && i.id === id);
  if (!multi) select(kind, id).catch(notify);
  const anchor = (mode) => canvas.getAnchor(kind, id, mode);
  const edit = (mode) => () => editObject(kind, id, mode, anchor(mode));
  let list;
  if (multi) {
    list = [[t('删除所选 ' + items.length + ' 项', 'Delete ' + items.length + ' selected items'), () => removeItems(items)]];
    if (items.every(item => item.kind === 'card'))
      list.unshift([t('逐张备注', 'Note on each'), () => openBatchNotes(items, anchor('notes'))]);
    if (items.filter(i => i.kind === 'card').length >= 2)
      list.unshift([t('写组说明', 'Group note'), describeSelection]);
  } else {
    list = [
      [t('取舍说明', 'Reference choices'), edit('decisions')],
      [t('写备注', 'Add note'), edit('notes')],
      [t('置于顶层', 'Bring to front'), () => layer(id, true)],
      [t('置于底层', 'Send to back'), () => layer(id, false)],
      [t('移出画板', 'Remove from board'), () => removeItems([{ kind, id }])],
    ];
  }
  const menu = $('context-menu');
  menu.replaceChildren();
  for (const [label, action] of list) {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.setAttribute('role', 'menuitem');
    btn.onclick = safe(async () => {
      menu.hidden = true;
      await opTail;
      await action();
    });
    menu.append(btn);
  }
  menu.hidden = false;
  menu.style.left = Math.max(2, Math.min(x, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(2, Math.min(y, innerHeight - menu.offsetHeight - 8)) + 'px';
  menu.firstElementChild.focus({ preventScroll: true });
}
async function layer(id, front) {
  const card = board.cards.find((c) => c.id === id);
  if (!card) return;
  const zs = board.cards.filter((c) => c.poolId === card.poolId).map((c) => c.z);
  await mutate('card.patch', { id, patch: { z: front ? Math.max(...zs) + 1 : Math.min(...zs) - 1 } });
}
document.addEventListener('pointerdown', (e) => {
  ++editRequest;
  if (!e.target.closest('#context-menu')) $('context-menu').hidden = true;
});
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || table.isOpen() || desk.dragging || document.querySelector('dialog[open]')) return;
  const menu = $('context-menu');
  if (e.key === 'Escape') {
    ++editRequest;
    if (catalog.escape()) { e.preventDefault(); return; }
    if (!menu.hidden) {
      menu.hidden = true;
      $('viewport').focus({ preventScroll: true });
      e.preventDefault();
      e.stopPropagation();
      return;
    }
  }
  if (!menu.hidden && menu.contains(e.target) && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    const buttons = [...menu.children];
    const index = buttons.indexOf(document.activeElement);
    buttons[(index + buttons.length + (e.key === 'ArrowDown' ? 1 : -1)) % buttons.length].focus();
    e.preventDefault();
    return;
  }
  if (
    e.target.closest('input,textarea,dialog,#object-editor,#context-menu,.desk-paper,.mdb-description,.mdb-tag-drawer,[contenteditable=true]') ||
    e.ctrlKey ||
    e.metaKey ||
    e.altKey
  )
    return;
  if (e.key === ' ' && !$('catalog').hidden && e.target.closest('#catalog')) return;
  if (e.key === ' ' && !e.target.closest('button') && !canvas.dragging && board?.cards.length) {
    e.preventDefault();
    if (!e.repeat) table.open(canvas.selectedItems.length > 1 ? undefined : e.target.closest('.mdb-card')?.dataset.cardId);
  }
  if (!onCanvas()) {
    if (e.key === 'Escape') { e.preventDefault(); setMode('board'); }
    return;
  }
  if (e.key === 'Delete' && !e.repeat && (pendingWrites.size || selectedItems().length)) {
    e.preventDefault();
    opTail.then(() => removeItems(selectedItems())).catch(notify);
  }
});
if (browser) {
  connected = true;
  browser.subscribe(refresh);
  syncStatus();
} else {
  const events = new EventSource('api/events');
  events.onopen = () => {
    connected = true;
    syncStatus();
    settings.flush().catch(notify);
    canvas.flushGroupNames().catch(notify);
  };
  events.onerror = () => {
    connected = false;
    syncStatus();
  };
  events.addEventListener('revision', (e) => {
    if (!board || Number(e.data) > board.revision) refresh();
  });
}
refresh();
