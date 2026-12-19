import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BoardLibrary } from '../board-library.mjs';
import { BoardStore } from '../store.mjs';

function workspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-archive-test-'));
  const libraries = [];
  t.after(() => {
    for (const item of libraries) item.close();
    if (path.dirname(root) === os.tmpdir() && path.basename(root).startsWith('mdb-archive-test-')) {
      fs.rmSync(root, {recursive: true, force: true, maxRetries: 3});
    }
  });
  return {root, library: (folder = path.join(root, 'data')) => {
    const library = new BoardLibrary(folder);
    libraries.push(library);
    return library;
  }};
}

test('新建独立画板，保留旧数据，重启后恢复上次打开的画板', t => {
  const space = workspace(t);
  const root = path.join(space.root, 'data');
  const old = new BoardStore(root);
  old.operate({type: 'settings.patch', patch: {name: '游戏概念'}});
  const snapshot = fs.readFileSync(old.file);
  const library = space.library(root);
  assert.equal(library.list().boards[0].name, '游戏概念');
  const fresh = library.create('  第二轮 / 新方案  ');
  assert.equal(fresh.name, '第二轮 / 新方案');
  assert.notEqual(fresh.path, root);
  assert.equal(library.get(fresh.id).board.pools.length, 1);
  assert.equal(library.get(fresh.id).board.cards.length, 0);
  assert.equal(library.get(fresh.id).board.revision, 0);
  assert.deepEqual(library.open({path: path.join(root, 'board.json')}), {id: 'default', name: '游戏概念', path: root});
  library.open({id: fresh.id});
  library.get(fresh.id).operate({type: 'settings.patch', patch: {name: '第三轮'}});
  library.close();
  const reopened = space.library(root);
  assert.equal(reopened.list().activeId, fresh.id);
  assert.equal(reopened.list().boards.length, 2);
  assert.equal(reopened.list().boards[0].name, '第三轮');
  assert.deepEqual(fs.readFileSync(old.file), snapshot);
});

test('从复制的旧存档打开，重定位原图，按文件和按目录打开同一份存档', t => {
  const space = workspace(t);
  const old = new BoardStore(path.join(space.root, 'original'));
  const original = old.importAsset({name: '像素', width: 1, height: 1, dataUrl: 'data:image/png;base64,iVBORw0KGgo='});
  old.operate({type: 'card.add', id: 'c', assetId: original.id, poolId: 'root', x: 0, y: 0, w: 1, h: 1});
  const copied = path.join(space.root, '另一个存档');
  fs.mkdirSync(path.join(copied, 'assets'), {recursive: true});
  fs.copyFileSync(old.file, path.join(copied, 'board.json'));
  fs.copyFileSync(original.originalPath, path.join(copied, 'assets', path.basename(original.url)));
  const library = space.library();
  const opened = library.open({path: '"' + path.join(copied, 'board.json') + '"'});
  const saved = library.get(opened.id);
  assert.deepEqual(saved.board.cards, old.board.cards);
  assert.equal(saved.board.assets[0].originalPath, path.join(copied, 'assets', path.basename(original.url)));
  assert.deepEqual(library.open({path: copied}), opened);
  assert.strictEqual(library.get(opened.id), saved);
  assert.equal(library.list().boards.length, 2);
  library.close();
  const moved = path.join(space.root, '移动后');
  fs.renameSync(copied, moved);
  const restarted = space.library();
  assert.equal(restarted.activeId, 'default');
  assert.throws(() => restarted.open({id: opened.id}), /找不到/);
  const found = restarted.open({path: moved});
  assert.ok(fs.existsSync(restarted.get(found.id).board.assets[0].originalPath));
});

test('损坏、空目录、缺少配套原图或有其他写入服务时，留在当前画板', t => {
  const space = workspace(t);
  const library = space.library();
  const current = library.create();
  const invalid = path.join(space.root, 'invalid');
  fs.mkdirSync(invalid);
  assert.throws(() => library.open({path: invalid}), /board.json/);
  assert.deepEqual(fs.readdirSync(invalid), []);
  fs.writeFileSync(path.join(invalid, 'board.json'), '{broken');
  assert.throws(() => library.open({path: invalid}), /board.json/);
  assert.deepEqual(fs.readdirSync(invalid), ['board.json']);
  const archive = new BoardStore(path.join(space.root, 'external'));
  const asset = archive.importAsset({name: '像素', width: 1, height: 1, dataUrl: 'data:image/png;base64,iVBORw0KGgo='});
  fs.rmSync(asset.originalPath);
  assert.throws(() => library.open({path: archive.file}), /assets/);
  assert.throws(() => library.open({path: 'board.json'}), /完整路径/);
  assert.throws(() => library.create(1), /名称/);
  assert.throws(() => library.open({id: 'absent'}), /找不到/);
  assert.throws(() => space.library(current.path), /正在使用/);
  const standalone = space.library(path.join(space.root, 'standalone'));
  assert.throws(() => library.open({path: standalone.root}), /正在使用/);
  assert.equal(library.list().activeId, current.id);
  assert.equal(library.list().boards.length, 2);
  standalone.close();
  assert.equal(library.open({path: standalone.root}).path, standalone.root);
});

test('最近顺序包含原画板，重复打开当前画板不写盘，索引损坏时保留存档', t => {
  const space = workspace(t);
  const library = space.library();
  library.open({id: 'default'});
  assert.ok(!fs.existsSync(library.indexFile));
  const first = library.create('一');
  const second = library.create('二');
  assert.deepEqual(library.list().boards.map(item => item.id), [second.id, first.id, 'default']);
  library.open({id: 'default'});
  assert.deepEqual(library.list().boards.map(item => item.id), ['default', second.id, first.id]);
  fs.utimesSync(library.indexFile, 10, 10);
  const timestamp = fs.statSync(library.indexFile).mtimeMs;
  library.open({id: 'default'});
  assert.equal(fs.statSync(library.indexFile).mtimeMs, timestamp);
  library.close();
  fs.writeFileSync(library.indexFile, 'broken');
  const backup = space.library();
  assert.match(backup.list().warning, /备份/);
  assert.equal(backup.activeId, second.id);
  backup.close();
  fs.writeFileSync(library.indexFile + '.bak', 'broken');
  const recovered = space.library();
  assert.equal(recovered.activeId, 'default');
  assert.deepEqual(new Set(recovered.list().boards.map(item => item.id)), new Set(['default', first.id, second.id]));
  assert.equal(recovered.open({id: first.id}).name, '一');
});
