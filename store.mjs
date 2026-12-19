import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { positionImportedCards } from './import-layout.mjs';
import { cardFrameLeft, fitPool, manualFrame, POOL_PADDING } from './public/pool-layout.mjs';
import { noteOwner, notesForGroup } from './public/group-notes.mjs';
import { isPreset, vocabularyOf } from './public/lenses.js';
import { contextPresets } from './public/vocabulary.js';
import { cleanPinterestTitle } from './public/pinterest-name.js';
import { isPinterestImageUrl, isPinterestShortUrl, pinterestPinId } from './public/pinterest-url.js';
import { PHOTO_SIZING_VERSION, upgradeDefaultPhotos } from './photo-layout-upgrade.mjs';

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireInput(condition, message, status) {
  if (!condition) throw new InputError(message, status);
}

function string(value, field, maxLength = 10000) {
  requireInput(typeof value === 'string' && value.length <= maxLength, `无效的 ${field}`);
  return value;
}

function nonEmpty(value, field, limit) {
  const result = string(value, field, limit).trim();
  requireInput(result.length, `${field} 不能为空`);
  return result;
}

function number(value, field, positive = false) {
  requireInput(Number.isFinite(value) && (!positive || value > 0), `无效的 ${field}`);
  return value;
}

function boolean(value, field) {
  requireInput(typeof value === 'boolean', `无效的 ${field}`);
  return value;
}

function id(value) {
  requireInput(typeof value === 'string' && /^[\w.-]{1,128}$/.test(value), '无效的 ID');
  return value;
}

function patchFields(target, patch, fields) {
  requireInput(patch && typeof patch === 'object' && !Array.isArray(patch), '缺少要更新的字段');
  for (const [key, value] of Object.entries(patch)) {
    requireInput(Object.hasOwn(fields, key), `无法更新字段 ${key}`);
    target[key] = fields[key](value, key);
  }
}

const size = (value, key) => number(value, key, true);
const geometry = { x: number, y: number, w: size, h: size };

function blankBoard(name = '') {
  return {
    revision: 0, photoSizingVersion: PHOTO_SIZING_VERSION, settings: { name, goal: '', direction: '', constraints: '' },
    pools: [{ id: 'root', parentId: null, title: '', x: 0, y: 0, w: 556, h: 484 }],
    cards: [], assets: [], annotations: [], selection: null, selectionItems: [], viewport: null,
  };
}

function lookup(array, key, label) {
  const value = array.find(entry => entry.id === key);
  requireInput(value, `找不到${label}`, 404);
  return value;
}

function item(board, kind, key) {
  requireInput(kind === 'card' || kind === 'pool', '选择类型无效');
  return lookup(kind === 'card' ? board.cards : board.pools, key, kind === 'card' ? '卡片' : '参考组');
}

function newId(board, key) {
  id(key);
  requireInput(![board.pools, board.cards, board.annotations].some(list => list.some(entry => entry.id === key)),
    '该 ID 已被使用', 409);
  return key;
}

function checkedItems(board, refs) {
  requireInput(Array.isArray(refs), '缺少对象列表');
  if (refs.length === 0) return [];
  const ids = new Set();
  const kinds = new Map();
  for (const pool of board.pools) kinds.set(pool.id, 'pool');
  for (const card of board.cards) kinds.set(card.id, 'card');
  const result = [];
  for (const ref of refs) {
    requireInput(ref && typeof ref === 'object', '无效的选择对象');
    requireInput(ref.kind === 'pool' || ref.kind === 'card', '选择类型无效');
    requireInput(kinds.get(ref.id) === ref.kind, '选择的对象已不存在', 404);
    if (ids.has(ref.id)) continue;
    ids.add(ref.id);
    result.push({ kind: ref.kind, id: ref.id });
  }
  return result;
}

function selectedCards(board, items) {
  const refs = checkedItems(board, items);
  requireInput(refs.length && refs.every(ref => ref.kind === 'card'), '批量写入时请只选择图片卡片。');
  const ids = new Set(refs.map(ref => ref.id));
  return board.cards.filter(card => ids.has(card.id));
}

function patchAnnotation(board, annotation, patch) {
  patchFields(annotation, patch, {
    text: value => nonEmpty(value, '组说明'), adopted: boolean, x: number, y: number,
    cardIds: ids => {
      requireInput(Array.isArray(ids), '请用列表指定组说明引用的卡片 ID。');
      const refs = checkedItems(board, ids.map(id => ({ kind: 'card', id })));
      return refs.map(ref => ref.id);
    },
  });
  requireInput((annotation.x === undefined) === (annotation.y === undefined), '请同时指定批注的 x、y 坐标。');
}

function setSelection(board, refs) {
  board.selectionItems = refs;
  board.selection = refs.length === 1 ? refs[0] : null;
}

function checkedVocabulary(value) {
  function names(values, field) {
    requireInput(Array.isArray(values), `请用列表指定${field}`);
    return [...new Set(Array.from(values, name => nonEmpty(name, field, 500)))];
  }
  requireInput(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => ['contexts', 'favorites', 'custom'].includes(key)),
    '无效的画板词库设置');
  const contexts = names(value.contexts, '创作语境');
  for (const name of contexts) {
    requireInput(contextPresets.some(context => context.name === name), `未知的创作语境「${name}」`);
  }
  const favorites = names(value.favorites, '常用标签');
  // A custom label pinned from a card remains available after removing that card.
  const custom = new Set([...names(value.custom, '自定义标签'), ...favorites].filter(name => !isPreset(name)));
  return { contexts, favorites, custom: [...custom] };
}

function reflow(board, ids) {
  if (!ids.size) return;
  const cardsByPool = new Map();
  for (const card of board.cards) {
    if (!ids.has(card.poolId)) continue;
    if (!cardsByPool.has(card.poolId)) cardsByPool.set(card.poolId, []);
    cardsByPool.get(card.poolId).push(card);
  }
  for (const pool of board.pools) {
    if (!ids.has(pool.id)) continue;
    const cards = cardsByPool.get(pool.id) || [];
    const fitted = fitPool(pool, cards, notesForGroup(board, pool.id), board.vocabulary);
    Object.assign(pool, fitted.pool);
    if (fitted.cards !== cards) {
      cards.forEach((card, i) => { card.x = fitted.cards[i].x; card.y = fitted.cards[i].y; });
    }
  }
}

function patchPool(pool, patch) {
  const {x, y} = pool;
  const base = { ...manualFrame(pool) };
  patchFields(pool, patch, { ...geometry, title: string });
  base.x += pool.x - x;
  base.y += pool.y - y;
  if (Object.hasOwn(patch, 'w')) { base.x = pool.x; base.w = pool.w; }
  if (Object.hasOwn(patch, 'h')) { base.y = pool.y; base.h = pool.h; }
  pool.base = base;
}

function updateDecision(target, op) {
  const aspect = nonEmpty(op.aspect, '维度', 500);
  const entry = target.decisions?.find(decision => decision.aspect === aspect);
  const next = { clear: 'take', take: 'avoid', avoid: 'clear' };
  const mode = op.type === 'decision.cycle' ? next[entry?.mode ?? 'clear'] : op.mode;
  requireInput(['take', 'avoid', 'clear'].includes(mode), '取舍需为 take、avoid 或 clear');
  const detail = op.detail === undefined ? undefined : string(op.detail, '具体说明').trim();
  const register = op.custom === true || mode !== 'clear' || entry;
  if (register && !isPreset(aspect) && !target.customAspects?.includes(aspect)) {
    (target.customAspects ??= []).push(aspect);
  }
  if (mode === 'clear') {
    if (entry) target.decisions = target.decisions.filter(decision => decision !== entry);
    return;
  }
  const decision = entry ?? { aspect, mode };
  if (!entry) (target.decisions ??= []).push(decision);
  decision.mode = mode;
  if (detail !== undefined) {
    if (detail) decision.detail = detail;
    else delete decision.detail;
  }
}

function removeItems(board, refs, affected) {
  const pools = new Map(board.pools.map(pool => [pool.id, pool]));
  const removedPools = new Set(refs.filter(ref => ref.kind === 'pool').map(ref => ref.id));
  const removedCards = new Set(refs.filter(ref => ref.kind === 'card').map(ref => ref.id));
  board.cards = board.cards.filter(card => {
    if (!removedCards.has(card.id) && !removedPools.has(card.poolId)) return true;
    removedCards.add(card.id);
    affected.add(card.poolId);
    return false;
  });
  const usedAssets = new Set(board.cards.map(card => card.assetId));
  board.assets = board.assets.filter(asset => asset.inLibrary !== false || usedAssets.has(asset.id));
  board.pools = board.pools.filter(pool => !removedPools.has(pool.id));
  for (const pool of board.pools) {
    while (removedPools.has(pool.parentId)) pool.parentId = pools.get(pool.parentId).parentId;
  }
  // Dropping the last reference keeps the group's text. Only losing the
  // group itself can move a note to the remaining references' common parent.
  board.annotations = board.annotations.filter(note => {
    const ownerRemoved = removedPools.has(note.poolId);
    const remaining = note.cardIds.filter(id => !removedCards.has(id));
    if (!ownerRemoved && remaining.length === note.cardIds.length) return true;
    note.cardIds = remaining;
    if (ownerRemoved) {
      note.poolId = noteOwner(board, { cardIds: remaining });
      if (!note.poolId) return false;
    }
    affected.add(note.poolId);
    return true;
  });
  setSelection(board, board.selectionItems.filter(ref => !removedPools.has(ref.id) && !removedCards.has(ref.id)));
}

function applyOperation(board, op) {
  requireInput(op && typeof op === 'object', '缺少操作');
  const affected = new Set();
  switch (op.type) {
    case 'settings.patch':
      patchFields(board.settings, op.patch, { name: string, goal: string, direction: string, constraints: string });
      break;
    case 'vocabulary.set': {
      // Compare just this editor's fields. Card edits and panning may continue independently.
      if (op.previous !== undefined) {
        const previous = checkedVocabulary(op.previous);
        const current = checkedVocabulary(vocabularyOf(board));
        requireInput(JSON.stringify(previous) === JSON.stringify(current),
          '这张画板的词库已在别处更改，请重新打开词库后再编辑。', 409);
      }
      board.vocabulary = checkedVocabulary(op.vocabulary);
      for (const pool of board.pools) affected.add(pool.id);
      break;
    }
    case 'asset.remove': {
      const asset = lookup(board.assets, op.id, '资料库图片');
      if (board.cards.some(card => card.assetId === asset.id)) asset.inLibrary = false;
      else board.assets = board.assets.filter(item => item.id !== asset.id);
      break;
    }
    case 'pool.add': {
      if (op.parentId != null) item(board, 'pool', op.parentId);
      requireInput(!['sourceTag', 'sourceCardId', 'tags', 'customAspects', 'decisions', 'referenceTags'].some(key => Object.hasOwn(op, key)),
        '请先创建参考组，再用 decision.set 设置组标签。');
      const pool = {
        id: newId(board, op.id), parentId: op.parentId ?? null, title: string(op.title ?? '', '组名'),
        x: number(op.x, 'x'), y: number(op.y, 'y'), w: size(op.w ?? 440, 'w'),
        h: size(op.h ?? 300, 'h'),
      };
      pool.base = manualFrame(pool);
      board.pools.push(pool);
      affected.add(pool.id);
      if (op.selectNew === true) setSelection(board, [{ kind: 'pool', id: pool.id }]);
      break;
    }
    case 'pool.patch':
      patchPool(item(board, 'pool', op.id), op.patch);
      affected.add(op.id);
      break;
    case 'pool.fit': {
      const pool = item(board, 'pool', op.id);
      const cards = board.cards.filter(card => card.poolId === pool.id);
      let left = Infinity, top = Infinity;
      for (const card of cards) {
        left = Math.min(left, pool.x + cardFrameLeft(card) - POOL_PADDING);
        top = Math.min(top, pool.y + card.y - POOL_PADDING);
      }
      pool.base = { x: cards.length ? left : pool.x, y: cards.length ? top : pool.y, w: 440, h: 300 };
      affected.add(op.id);
      break;
    }
    case 'card.add':
    case 'cards.add': {
      const pool = item(board, 'pool', op.poolId);
      const batch = op.type === 'cards.add';
      const items = batch ? op.items : [op];
      requireInput(Array.isArray(items) && items.length > 0, '缺少要添加的图片卡片');
      const existing = board.cards.filter(c => c.poolId === pool.id);
      let z = existing.reduce((max, card) => Math.max(max, card.z), 0);
      const added = items.map(entry => {
        requireInput(entry && typeof entry === 'object', '无效的图片卡片');
        const asset = lookup(board.assets, entry.assetId, '原图');
        requireInput(asset.inLibrary !== false, '这张图已从资料库移除。重新导入即可再次添加。', 409);
        const card = {
          id: newId(board, entry.id), poolId: pool.id, assetId: asset.id,
          x: batch ? 0 : number(entry.x, 'x'), y: batch ? 0 : number(entry.y, 'y'),
          w: size(entry.w, 'w'), h: size(entry.h, 'h'), z: ++z, tags: [], notes: [],
        };
        board.cards.push(card);
        return card;
      });
      if (batch) {
        const base = manualFrame(pool);
        const drop = op.drop == null ? null : {
          x: number(op.drop.x, 'x') + base.x - pool.x,
          y: number(op.drop.y, 'y') + base.y - pool.y,
        };
        positionImportedCards(pool, existing, added, drop);
        if (op.selectLast === true) setSelection(board, [{ kind: 'card', id: added.at(-1).id }]);
      }
      affected.add(op.poolId);
      break;
    }
    case 'card.patch': {
      const card = item(board, 'card', op.id);
      affected.add(card.poolId);
      patchFields(card, op.patch, {
        ...geometry, z: number, poolId: value => item(board, 'pool', value).id,
      });
      affected.add(card.poolId);
      break;
    }
    case 'card.remove':
      removeItems(board, checkedItems(board, [{kind:'card', id:op.id}]), affected);
      break;
    case 'items.remove':
      removeItems(board, checkedItems(board, op.items), affected);
      break;
    case 'items.move': {
      const refs = checkedItems(board, op.items);
      const dx = number(op.dx, 'dx'), dy = number(op.dy, 'dy');
      const moving = new Set(refs.map(ref => ref.id));
      for (const pool of board.pools) {
        if (moving.has(pool.id)) patchPool(pool, { x: pool.x + dx, y: pool.y + dy });
      }
      for (const card of board.cards) {
        if (!moving.has(card.id) || moving.has(card.poolId)) continue;
        card.x += dx;
        card.y += dy;
        affected.add(card.poolId);
      }
      break;
    }
    case 'items.tag': {
      const tag = nonEmpty(op.tag, '读图线索', 500);
      for (const card of selectedCards(board, op.items)) {
        if (!card.tags.includes(tag)) card.tags.push(tag);
        affected.add(card.poolId);
      }
      break;
    }
    case 'tag.add':
    case 'tag.remove': {
      requireInput(op.kind === 'card', '读图线索只能写在图片上。请指定图片卡片。');
      const target = item(board, 'card', op.id);
      const tag = nonEmpty(op.tag, '标签', 500);
      if (op.type === 'tag.remove') target.tags = target.tags.filter(value => value !== tag);
      else if (!target.tags.includes(tag)) target.tags.push(tag);
      affected.add(target.poolId);
      break;
    }
    case 'decision.set':
    case 'decision.cycle': {
      const kind = op.kind ?? 'card';
      const target = item(board, kind, op.id);
      // A pool's old top-level decisions and customAspects are historical data.
      const tags = kind === 'pool' ? (target.referenceTags ??= { decisions: [], customAspects: [] }) : target;
      updateDecision(tags, op);
      affected.add(kind === 'pool' ? target.id : target.poolId);
      break;
    }
    case 'items.note':
    case 'note.add': {
      const cards = op.type === 'items.note' ? selectedCards(board, op.items) : [item(board, 'card', op.id)];
      const text = nonEmpty(op.text, '备注', 10000);
      const adopted = boolean(op.adopted ?? false, 'adopted');
      for (const card of cards) {
        card.notes.push({ id: randomUUID(), text, adopted });
        affected.add(card.poolId);
      }
      break;
    }
    case 'note.promoteTag': {
      const card = item(board, 'card', op.id);
      const tag = nonEmpty(op.tag, '读图线索', 500);
      const adopted = card.notes.find(note => note.text === tag && note.adopted);
      if (!card.tags.includes(tag)) {
        requireInput(adopted, '找不到这条读图线索。', 404);
        break;
      }
      if (!adopted) {
        const note = card.notes.find(note => note.text === tag);
        if (note) note.adopted = true;
        else card.notes.push({ id: randomUUID(), text: tag, adopted: true });
      }
      card.tags = card.tags.filter(value => value !== tag);
      affected.add(card.poolId);
      break;
    }
    case 'note.patch': {
      const card = item(board, 'card', op.id);
      const note = lookup(card.notes, op.noteId, '备注');
      patchFields(note, op.patch, { text: value => nonEmpty(value, '备注', 10000), adopted: boolean });
      affected.add(card.poolId);
      break;
    }
    case 'note.remove': {
      const card = item(board, 'card', op.id);
      lookup(card.notes, op.noteId, '备注');
      card.notes = card.notes.filter(note => note.id !== op.noteId);
      affected.add(card.poolId);
      break;
    }
    case 'annotation.add': {
      const annotation = { id: newId(board, op.id ?? randomUUID()) };
      const { text, adopted = false, cardIds = [], x, y } = op;
      const fields = { text, adopted, cardIds };
      if (x !== undefined || y !== undefined) Object.assign(fields, { x, y });
      patchAnnotation(board, annotation, fields);
      if (op.poolId === undefined) {
        requireInput(annotation.cardIds.length >= 2, '自动归组至少需要两张不同的图片卡片。');
        annotation.poolId = noteOwner(board, annotation);
      } else {
        annotation.poolId = item(board, 'pool', op.poolId).id;
      }
      board.annotations.push(annotation);
      affected.add(annotation.poolId);
      break;
    }
    case 'annotation.patch':
    case 'annotation.remove': {
      const annotation = lookup(board.annotations, op.id, '组说明');
      if (op.type === 'annotation.patch') patchAnnotation(board, annotation, op.patch);
      else board.annotations = board.annotations.filter(entry => entry.id !== op.id);
      affected.add(annotation.poolId);
      break;
    }
    case 'select':
      setSelection(board, op.id == null && op.kind == null ? [] : checkedItems(board, [{kind:op.kind, id:op.id}]));
      break;
    case 'select.many':
      setSelection(board, checkedItems(board, op.items));
      break;
    case 'viewport.set':
      board.viewport = { x: number(op.x, 'x'), y: number(op.y, 'y'), zoom: size(op.zoom, 'zoom') };
      break;
    default:
      throw new InputError('未知操作');
  }
  reflow(board, affected);
}

const formats = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml' };

const removalMarker = '.pending-removal-';

function managedFile(name) {
  return /^[a-f0-9]{64}\.[a-z]+$/.test(name) && Object.hasOwn(formats, path.extname(name).slice(1));
}

function isPinterestSource(source) {
  const url = typeof source === 'string' && URL.parse(source);
  return url && (isPinterestImageUrl(url) || isPinterestShortUrl(url) || pinterestPinId(url));
}

// Reserve occupied names too, including names supplied by local files and older archives.
// Keep the counter on the board so deleting a reference won't recycle its number.
function numberPinterestAssets(board, unnamed) {
  if (!unnamed.length) return;
  let number = board.pinterestNameSequence ?? 0;
  if (!Number.isSafeInteger(number) || number < 0 || number > Number.MAX_SAFE_INTEGER - unnamed.length) number = 0;
  for (const asset of board.assets) {
    const match = /^Pinterest 参考 (\d+)$/.exec(asset.name);
    const used = match ? Number(match[1]) : 0;
    if (Number.isSafeInteger(used) && used <= Number.MAX_SAFE_INTEGER - unnamed.length) number = Math.max(number, used);
  }
  for (const asset of unnamed) asset.name = 'Pinterest 参考 ' + String(++number).padStart(2, '0');
  board.pinterestNameSequence = number;
}

export function imageFormat(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  const start = bytes.subarray(0, 256).toString('latin1');
  if (start.startsWith('GIF87a') || start.startsWith('GIF89a')) return 'gif';
  if (start.startsWith('RIFF') && start.slice(8, 12) === 'WEBP') return 'webp';
  if (start.slice(4, 8) === 'ftyp' && /avif|avis/.test(start.slice(8, 48))) return 'avif';
  if (start.startsWith('BM')) return 'bmp';
  if (start.startsWith('\x00\x00\x01\x00')) return 'ico';
  const xml = bytes.subarray(0, 8192).toString('utf8').trimStart();
  if (/^(?:(?:<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE\s+svg\b[^>]*>)\s*)*<svg(?:\s|>)/i.test(xml)) return 'svg';
  throw new InputError('未识别的图片格式。可复制图片并粘贴，或拖入 PNG、JPEG、WebP 等图片。', 415);
}

export const imageType = format => formats[format];
export const maxImageBytes = 32 * 1024 * 1024;

export function atomicWrite(file, contents) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, contents, { flag: 'wx', flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function readBoard(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  data.annotations ??= [];
  if (!Number.isSafeInteger(data.revision) || !data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings) ||
      !Array.isArray(data.pools) || !Array.isArray(data.annotations) ||
      !Array.isArray(data.cards) || !Array.isArray(data.assets)) throw new Error('无效的画板文件');
  for (const asset of data.assets) {
    const filename = typeof asset?.url === 'string' ? path.basename(asset.url) : '';
    if (!managedFile(filename) || asset.url !== '/assets/' + filename || path.parse(filename).name !== asset.id) {
      throw new InputError('存档中的原图记录无效，请检查 board.json。', 422);
    }
  }
  // Existing boards retain their previous hand-sized frames and selected card.
  for (const pool of data.pools) pool.base ??= manualFrame(pool);
  // Resolve former floating notes once, before any card can move to another group.
  const cardIds = new Set(data.cards.map(card => card.id));
  data.annotations = data.annotations.filter(note => {
    if (!Array.isArray(note?.cardIds) || typeof note.text !== 'string' || !note.text.trim()) return false;
    note.cardIds = [...new Set(note.cardIds.filter(id => cardIds.has(id)))];
    if (note.poolId == null && note.cardIds.length < 2) return false;
    note.poolId = noteOwner(data, note);
    return note.poolId !== undefined;
  });
  upgradeDefaultPhotos(data);
  reflow(data, new Set(data.pools.map(pool => pool.id)));
  setSelection(data, checkedItems(data, data.selectionItems ?? (data.selection ? [data.selection] : [])));
  return data;
}

export class BoardStore {
  constructor(root, { existing = false, name = '' } = {}) {
    this.root = path.resolve(root);
    this.file = path.join(this.root, 'board.json');
    this.assetsDir = path.join(this.root, 'assets');
    if (!fs.existsSync(this.file) && !fs.existsSync(this.file + '.bak')) {
      if (existing) throw new InputError('这个目录里找不到画板存档 board.json。', 404);
      fs.mkdirSync(this.root, { recursive: true });
      atomicWrite(this.file, JSON.stringify(blankBoard(name), null, 2));
    }
    let recovering = false;
    try {
      this.board = readBoard(this.file);
    } catch (error) {
      if (!fs.existsSync(this.file + '.bak')) {
        if (existing) throw new InputError('无法读取这份画板存档，请检查 board.json。', 422);
        throw error;
      }
      this.board = readBoard(this.file + '.bak');
      recovering = true;
    }
    // Originals stay portable if the project folder is moved.
    for (const asset of this.board.assets) {
      asset.originalPath = path.join(this.assetsDir, path.basename(asset.url));
      if (existing && !fs.statSync(asset.originalPath, { throwIfNoEntry: false })?.isFile()) {
        throw new InputError('缺少这份存档的原图。请将配套的 assets 文件夹和 board.json 放在一起。', 422);
      }
    }
    fs.mkdirSync(this.assetsDir, { recursive: true });
    if (recovering) {
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, this.file + '.damaged-' + Date.now());
      atomicWrite(this.file, JSON.stringify(this.board, null, 2));
    }
    this.pendingRemovals = new Set(fs.readdirSync(this.assetsDir, { withFileTypes:true })
      .filter(file => file.isFile() && file.name.startsWith(removalMarker))
      .map(file => file.name.slice(removalMarker.length)).filter(managedFile));
    if (this.pendingRemovals.size) {
      try {
        const backup = fs.existsSync(this.file + '.bak') ? readBoard(this.file + '.bak') : {assets:[]};
        this.collectOriginals(backup);
      } catch {
        // An unreadable backup is replaced by the next successful save.
      }
    }
    this.onChange = () => {};
    // Repair just the affected titles in one ordinary save, retaining a pre-repair backup.
    const titles = new Map();
    for (const asset of this.board.assets) {
      if (!isPinterestSource(asset.source) || /^Pinterest 参考 \d+$/.test(asset.name)) continue;
      const title = cleanPinterestTitle(asset.name);
      if (!title || title !== asset.name) titles.set(asset.id, title);
    }
    if (titles.size) this.commit(board => {
      const unnamed = [];
      for (const asset of board.assets) {
        if (!titles.has(asset.id)) continue;
        asset.name = titles.get(asset.id);
        if (!asset.name) unnamed.push(asset);
      }
      numberPinterestAssets(board, unnamed);
    });
  }

  collectOriginals(backup) {
    if (!this.pendingRemovals.size) return;
    const referenced = board => new Set(board.assets.map(asset => path.basename(asset.url)));
    const current = referenced(this.board), previous = referenced(backup);
    for (const name of this.pendingRemovals) {
      try {
        if (!current.has(name)) {
          if (previous.has(name)) continue;
          fs.rmSync(path.join(this.assetsDir, name), { force:true });
        }
        fs.rmSync(path.join(this.assetsDir, removalMarker + name), { force:true });
        this.pendingRemovals.delete(name);
      } catch {
        // A busy file (e.g. an open Windows image viewer) can be retried after a later save.
      }
    }
  }

  commit(update) {
    // Local API requests meet here; no awaiting between read, mutation and replacement.
    const previous = this.board;
    const next = structuredClone(previous);
    update(next);
    next.revision += 1;
    if (next.assets.length < previous.assets.length) {
      const retained = new Set(next.assets.map(asset => asset.id));
      for (const asset of previous.assets) {
        const name = path.basename(asset.url);
        if (retained.has(asset.id) || this.pendingRemovals.has(name)) continue;
        if (!managedFile(name) || asset.url !== '/assets/' + name || !name.startsWith(asset.id + '.')) continue;
        // Record the deletion before replacing either snapshot so a crash can resume cleanup.
        fs.writeFileSync(path.join(this.assetsDir, removalMarker + name), '', { flag:'a', flush:true });
        this.pendingRemovals.add(name);
      }
    }
    atomicWrite(this.file + '.bak', JSON.stringify(previous, null, 2));
    atomicWrite(this.file, JSON.stringify(next, null, 2));
    this.board = next;
    this.collectOriginals(previous);
    this.onChange(next.revision);
    return next;
  }

  operate(op) {
    return this.commit(board => applyOperation(board, op));
  }

  importAsset(payload) {
    requireInput(payload && typeof payload === 'object', '缺少图片');
    const width = size(payload.width, 'width');
    const height = size(payload.height, 'height');
    const source = payload.source == null ? '' : string(payload.source, '来源', 16000);
    const name = isPinterestSource(source)
      ? cleanPinterestTitle(string(payload.name ?? '', '文件名', 1500))
      : nonEmpty(payload.name || '图片', '文件名', 1500);
    const data = payload.dataUrl;
    requireInput(typeof data === 'string', '缺少图片内容');
    const comma = data.indexOf(',');
    requireInput(comma >= 0 && /^data:[^,]*;base64$/i.test(data.slice(0, comma)), '需要 base64 图片');
    const bytes = Buffer.from(data.slice(comma + 1), 'base64');
    requireInput(bytes.length > 0 && bytes.length <= maxImageBytes, '图片为空或超过 32 MB', 413);
    const format = imageFormat(bytes);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const existing = this.board.assets.find(asset => asset.id === hash);
    const fileName = `${hash}.${format}`;
    const originalPath = path.join(this.assetsDir, fileName);
    if (!fs.existsSync(originalPath)) atomicWrite(originalPath, bytes);
    if (existing) {
      if (existing.inLibrary !== false) return existing;
      const updated = this.commit(board => { delete lookup(board.assets, hash, '原图').inLibrary; });
      return lookup(updated.assets, hash, '原图');
    }
    const updated = this.commit(board => {
      const asset = { id: hash, name, width, height, url: '/assets/' + fileName, originalPath, source };
      board.assets.push(asset);
      if (!name) numberPinterestAssets(board, [asset]);
    });
    return lookup(updated.assets, hash, '原图');
  }
}
