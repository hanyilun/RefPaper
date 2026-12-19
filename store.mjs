import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import {
  InputError, imageFormat, imageType, maxImageBytes, blankBoard, applyOperation,
  normalizeBoard, createAssetMetadata, addAssetMetadata, pinterestTitleRepair,
} from './public/board-model.js';

export { InputError, imageFormat, imageType, maxImageBytes };

const removalMarker = '.pending-removal-';

function managedFile(name) {
  return /^[a-f0-9]{64}\.[a-z]+$/.test(name) && !!imageType(path.extname(name).slice(1));
}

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
  const data = normalizeBoard(JSON.parse(fs.readFileSync(file, 'utf8')));
  for (const asset of data.assets) {
    const filename = typeof asset?.url === 'string' ? path.basename(asset.url) : '';
    if (!managedFile(filename) || asset.url !== '/assets/' + filename || path.parse(filename).name !== asset.id) {
      throw new InputError('存档中的原图记录无效，请检查 board.json。', 422);
    }
  }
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
    const repair = pinterestTitleRepair(this.board);
    if (repair) this.commit(repair);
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
    if (!payload || typeof payload !== 'object') throw new InputError('缺少图片');
    const data = payload.dataUrl;
    if (typeof data !== 'string') throw new InputError('缺少图片内容');
    const comma = data.indexOf(',');
    if (comma < 0 || !/^data:[^,]*;base64$/i.test(data.slice(0, comma))) throw new InputError('需要 base64 图片');
    const bytes = Buffer.from(data.slice(comma + 1), 'base64');
    if (!bytes.length || bytes.length > maxImageBytes) throw new InputError('图片为空或超过 32 MB', 413);
    const format = imageFormat(bytes);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const asset = createAssetMetadata(payload, hash, format);
    asset.originalPath = path.join(this.assetsDir, path.basename(asset.url));
    if (!fs.existsSync(asset.originalPath)) atomicWrite(asset.originalPath, bytes);
    const existing = this.board.assets.find(entry => entry.id === hash);
    if (existing && existing.inLibrary !== false) return existing;
    let stored;
    this.commit(board => { stored = addAssetMetadata(board, asset); });
    return stored;
  }
}
