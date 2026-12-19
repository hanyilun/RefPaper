import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { atomicWrite, BoardStore, InputError } from './store.mjs';

const archiveId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

function pathKey(directory) {
  const real = fs.realpathSync.native(directory);
  return process.platform === 'win32' ? real.toLowerCase() : real;
}

// One contender file per process/attempt, so clearing a crashed writer's claim can
// never remove a new owner's claim. Locks live outside portable archive folders.
function lockDirectory(directory) {
  const locks = path.join(os.tmpdir(), 'local-moodboard-writers');
  fs.mkdirSync(locks, {recursive: true});
  const prefix = createHash('sha256').update(pathKey(directory)).digest('hex') + '.';
  const mine = prefix + process.pid + '.' + randomUUID();
  const release = () => fs.rmSync(path.join(locks, mine), {force: true});
  fs.writeFileSync(path.join(locks, mine), '', {flag: 'wx'});
  try {
    for (const entry of fs.readdirSync(locks)) {
      if (entry === mine || !entry.startsWith(prefix)) continue;
      const pid = Number(entry.slice(prefix.length).split('.')[0]);
      if (!Number.isSafeInteger(pid) || pid <= 0) continue;
      try { process.kill(pid, 0); }
      catch (error) {
        if (error.code === 'ESRCH') {
          fs.rmSync(path.join(locks, entry), {force: true});
          continue;
        }
        if (error.code !== 'EPERM') throw error;
      }
      throw new InputError('另一个画板服务正在使用这份存档，请先关闭那个服务。', 409);
    }
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

function archiveDirectory(input) {
  if (typeof input !== 'string') throw new InputError('请选择画板存档。');
  const value = input.trim().replace(/^"(.*)"$/, '$1');
  if (!path.isAbsolute(value) || value.includes('\0')) {
    throw new InputError('请输入存档文件夹或 board.json 的完整路径。');
  }
  const absolute = path.resolve(value);
  const stat = fs.statSync(absolute, {throwIfNoEntry: false});
  if (stat?.isDirectory()) return absolute;
  if (!stat) throw new InputError('找不到这个存档路径。', 404);
  if (stat.isFile() && path.basename(absolute).toLowerCase() === 'board.json') return path.dirname(absolute);
  throw new InputError('请选择存档目录里的 board.json 文件。');
}

function readIndex(file) {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(saved.boards)) throw new Error('无效的画板列表');
  const ids = new Set();
  for (const record of saved.boards) {
    if ((!archiveId.test(record?.id) && record?.id !== 'default') || ids.has(record.id) ||
        (record.path !== undefined && (typeof record.path !== 'string' || !path.isAbsolute(record.path)))) {
      throw new Error('无效的画板列表');
    }
    ids.add(record.id);
  }
  if (!ids.has('default')) saved.boards.push({id: 'default'});
  if (saved.activeId !== 'default' && !ids.has(saved.activeId)) throw new Error('无效的上次打开画板');
  return saved;
}

export class BoardLibrary {
  constructor(root) {
    this.root = path.resolve(root);
    this.directory = path.join(this.root, '.moodboards');
    this.indexFile = path.join(this.directory, 'index.json');
    this.loaded = new Map();
    this.records = [{id: 'default'}];
    this.activeId = 'default';
    fs.mkdirSync(this.root, {recursive: true});
    try {
      this.load('default', this.root);
      if (fs.existsSync(this.indexFile) || fs.existsSync(this.indexFile + '.bak')) {
        this.restoreIndex();
        if (this.activeId !== 'default') {
          try { this.get(this.activeId); }
          catch {
            // An unplugged or moved archive remains in the list and can be opened again.
            this.activeId = 'default';
            this.selectionNeedsSave = true;
          }
        }
      }
    } catch (error) {
      this.close();
      throw error;
    }
  }

  restoreIndex() {
    for (const file of [this.indexFile, this.indexFile + '.bak']) {
      try {
        const index = readIndex(file);
        this.records = index.boards;
        this.activeId = index.activeId;
        if (file === this.indexFile) return;
        this.warning = '画板列表已从备份恢复。';
        break;
      } catch { /* Try the previous index, then discover managed archives below. */ }
    }
    this.warning ??= '画板列表损坏，已找回本机存档。其他目录里的存档可以按路径打开。';
    const known = new Set(this.records.map(record => record.id));
    this.records.push(...fs.readdirSync(this.directory, {withFileTypes: true})
      .filter(entry => entry.isDirectory() && archiveId.test(entry.name) && !known.has(entry.name))
      .map(entry => ({id: entry.name})));
  }

  location(record) {
    if (record.id === 'default') return this.root;
    return record.path ?? path.join(this.directory, record.id);
  }

  load(id, directory, options) {
    if (!fs.statSync(directory, {throwIfNoEntry: false})?.isDirectory()) throw new InputError('找不到这份存档的目录。', 404);
    const release = lockDirectory(directory);
    try {
      const store = new BoardStore(directory, options);
      this.loaded.set(id, {store, release});
      return store;
    } catch (error) {
      release();
      if (options?.existing && !error.status) throw new InputError('画板存档无法读取，请检查 board.json 及其备份。', 422);
      throw error;
    }
  }

  get(id) {
    if (this.loaded.has(id)) return this.loaded.get(id).store;
    const record = this.records.find(entry => entry.id === id);
    if (!record) throw new InputError('找不到这份画板存档。', 404);
    return this.load(id, this.location(record), {existing: true});
  }

  describe(record) {
    const directory = this.location(record);
    let name = record.name;
    if (this.loaded.has(record.id)) name = this.loaded.get(record.id).store.board.settings.name;
    else {
      try { name = JSON.parse(fs.readFileSync(path.join(directory, 'board.json'), 'utf8')).settings.name; }
      catch { /* Keep the last available name for offline archives. */ }
    }
    return {id: record.id, name: name || '', path: directory};
  }

  list() {
    const boards = this.records.map(record => this.describe(record));
    boards.sort((left, right) => Number(right.id === this.activeId) - Number(left.id === this.activeId));
    return {activeId: this.activeId, boards, ...(this.warning && {warning: this.warning})};
  }

  activate(record) {
    const current = this.describe(record);
    if (record.id === this.activeId && !this.selectionNeedsSave) return current;
    const others = this.records.filter(entry => entry.id !== record.id);
    const boards = [{...record, name: current.name}, ...others];
    fs.mkdirSync(this.directory, {recursive: true});
    if (this.warning && fs.existsSync(this.indexFile)) {
      fs.copyFileSync(this.indexFile, this.indexFile + '.damaged-' + randomUUID());
    }
    atomicWrite(this.indexFile + '.bak', JSON.stringify({activeId: this.activeId, boards: this.records}, null, 2));
    atomicWrite(this.indexFile, JSON.stringify({activeId: record.id, boards}, null, 2));
    this.records = boards;
    this.activeId = record.id;
    this.selectionNeedsSave = false;
    this.warning = undefined;
    return current;
  }

  create(name = '') {
    if (typeof name !== 'string' || name.length > 240) throw new InputError('画板名称无效，最多可输入 240 个字符。');
    const id = randomUUID();
    const record = {id};
    const directory = this.location(record);
    fs.mkdirSync(this.directory, {recursive: true});
    fs.mkdirSync(directory);
    try {
      this.load(id, directory, {name: name.trim()});
      return this.activate(record);
    } catch (error) {
      this.unload(id);
      // This directory was exclusively created above and has not been published.
      fs.rmSync(directory, {recursive: true, force: true});
      throw error;
    }
  }

  open(input) {
    if (!input || (Object.hasOwn(input, 'path') === Object.hasOwn(input, 'id'))) {
      throw new InputError('请选择一份已有画板存档。');
    }
    let record;
    if (Object.hasOwn(input, 'id')) {
      record = this.records.find(entry => entry.id === input.id);
      if (!record) throw new InputError('找不到这份画板存档。', 404);
    } else {
      const directory = archiveDirectory(input.path);
      const key = pathKey(directory);
      record = this.records.find(entry => {
        try { return pathKey(this.location(entry)) === key; }
        catch { return false; }
      });
      if (!record) record = {id: randomUUID(), path: directory};
    }
    const directory = this.location(record);
    if (!fs.existsSync(path.join(directory, 'board.json')) && !fs.existsSync(path.join(directory, 'board.json.bak'))) {
      throw new InputError('这个目录里找不到画板存档 board.json。', 404);
    }
    const loaded = this.loaded.has(record.id);
    if (!loaded) this.load(record.id, directory, {existing: true});
    try { return this.activate(record); }
    catch (error) {
      if (!loaded) this.unload(record.id);
      throw error;
    }
  }

  unload(id) {
    this.loaded.get(id)?.release();
    this.loaded.delete(id);
  }

  close() {
    for (const id of this.loaded.keys()) this.unload(id);
  }
}
