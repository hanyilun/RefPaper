import './locale-zh.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { BoardStore, InputError } from '../store.mjs';
import { createLocalServer } from '../server.mjs';
import { fitPool } from '../public/pool-layout.mjs';

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-annotation-'));
  t.after(() => {
    if (path.dirname(dir) === os.tmpdir() && path.basename(dir).startsWith('mdb-annotation-')) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  const store = new BoardStore(dir);
  const asset = store.importAsset({ name: '原图', width: 1, height: 1, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
  store.operate({ type: 'pool.add', id: 'side', parentId: 'root', x: 1200, y: 0 });
  for (const [index, id] of ['a', 'b', 'c', 'd'].entries()) {
    store.operate({
      type: 'card.add', poolId: id === 'b' ? 'side' : 'root', id,
      assetId: asset.id, x: 30 + index * 250, y: 20, w: 220, h: 220,
    });
  }
  return store;
}

const add = { type: 'annotation.add', id: 'shared', cardIds: ['c', 'a', 'b'], text: '  共同的语境  ' };

test('旧板打开不改写。跨组说明只保存一份，兼容原位置字段与采用状态', t => {
  const old = fixture(t);
  const data = JSON.parse(fs.readFileSync(old.file, 'utf8'));
  delete data.annotations;
  delete data.settings.direction;
  const before = JSON.stringify(data);
  fs.writeFileSync(old.file, before);
  const store = new BoardStore(old.root);
  assert.equal(fs.readFileSync(old.file, 'utf8'), before);
  assert.equal(store.board.revision, data.revision);
  assert.deepEqual(store.board.annotations, []);
  const snapshot = store.operate(add);
  const expected = { id: add.id, poolId: 'root', cardIds: add.cardIds, text: '共同的语境', adopted: false };
  assert.deepEqual(snapshot.annotations, [expected]);
  assert.deepEqual(snapshot.cards, data.cards);
  assert.deepEqual(snapshot.pools[1], data.pools[1]);
  assert.deepEqual(snapshot.pools[0], fitPool(data.pools[0], data.cards.filter(c => c.poolId === 'root'), [expected]).pool);
  assert.throws(() => store.operate({ type: 'settings.patch', patch: { direction: 5 } }), InputError);
  store.operate({ type: 'settings.patch', patch: { direction: '收敛的幽默' } });
  store.operate({ type: 'annotation.patch', id: add.id, patch: { x: -100, y: 0 } });
  store.operate({ type: 'card.patch', id: 'b', patch: { x: 999 } });
  store.operate({ type: 'annotation.patch', id: add.id, patch: { text: '新解读', adopted: true } });
  const reopened = new BoardStore(store.root);
  assert.deepEqual(reopened.board.settings, { ...data.settings, direction: '收敛的幽默' });
  assert.deepEqual(reopened.board.annotations, [{ ...expected, x: -100, y: 0, text: '新解读', adopted: true }]);
  assert.equal(reopened.board.cards.find(card => card.id === 'b').x, 999);
  reopened.operate({ type: 'annotation.remove', id: add.id });
  assert.deepEqual(new BoardStore(store.root).board.annotations, []);
});

test('组说明拒绝无效组、卡片、字段和位置，失败不会留下半次写入', t => {
  const store = fixture(t);
  store.operate(add);
  const original = fs.readFileSync(store.file);
  const patch = { type: 'annotation.patch', id: add.id };
  for (const op of [
    add, { ...add, id: 'a' }, { ...add, id: 'root' },
    ...['a', 'missing', null].map(poolId => ({ ...add, id: 'new', poolId })),
    ...[['a'], ['a', 'a'], ['a', 'root'], ['a', 'missing'], null].map(cardIds => ({ ...add, id: 'new', cardIds })),
    { ...add, id: 'new', text: '   ' }, { ...add, id: 'new', x: 1 },
    ...[{ x: 2 }, { x: Infinity, y: 1 }, { text: '' }, { text: '新解读', adopted: 1 }, { cardIds: ['a', 'root'] },
      { cardIds: ['missing'], text: '不可部分保存' }, { cardIds: 'a' }, { poolId: 'side' }]
      .map(fields => ({ ...patch, patch: fields })),
    { type: 'annotation.remove', id: 'missing' },
  ]) assert.throws(() => store.operate(op), InputError);
  assert.deepEqual(fs.readFileSync(store.file), original);
  assert.equal(store.board.annotations[0].text, '共同的语境');
});

test('删卡修剪引用，最后一张卡片删除后组说明仍独立存在', t => {
  const store = fixture(t);
  store.operate(add);
  store.operate({ type: 'annotation.add', cardIds: ['d', 'c', 'a', 'c'], text: '另一条' });
  const pruned = store.operate({ type: 'items.remove', items: [{ kind: 'pool', id: 'side' }, { kind: 'card', id: 'd' }] });
  assert.deepEqual(pruned.annotations.map(a => a.cardIds), [['c', 'a'], ['c', 'a']]);
  assert.notEqual(pruned.annotations[0].id, pruned.annotations[1].id);
  store.operate({ type: 'card.remove', id: 'c' });
  assert.deepEqual(store.board.annotations.map(a => a.cardIds), [['a'], ['a']]);
  store.operate({ type: 'card.remove', id: 'a' });
  assert.deepEqual(new BoardStore(store.root).board.annotations, pruned.annotations.map(a => ({ ...a, cardIds: [] })));
  assert.equal(store.board.assets.length, 1);
});

test('旧多图批注只在内存中归入最近共同组，独立树用首图的组，移动卡片不改写所属组', t => {
  const store = fixture(t);
  store.operate({ type: 'pool.add', id: 'child', parentId: 'side', x: 1400, y: 500 });
  store.operate({ type: 'pool.add', id: 'tree2', x: 1800, y: 1000 });
  store.operate({ type: 'card.patch', id: 'a', patch: { poolId: 'child' } });
  store.operate({ type: 'card.patch', id: 'd', patch: { poolId: 'tree2' } });
  const legacy = JSON.parse(fs.readFileSync(store.file, 'utf8'));
  legacy.annotations = [
    { id: 'joint', cardIds: ['a', 'b'], text: '最近共同组', adopted: true, x: 12, y: 7 },
    { id: 'forest', cardIds: ['d', 'a', 'c'], text: '跨树', adopted: false },
    { id: 'damaged', cardIds: ['b', 'b', 'missing'], text: '无效引用', adopted: false },
  ];
  const raw = JSON.stringify(legacy);
  fs.writeFileSync(store.file, raw);
  const reopened = new BoardStore(store.root);
  assert.equal(fs.readFileSync(store.file, 'utf8'), raw);
  const expected = [{ ...legacy.annotations[0], poolId: 'side' }, { ...legacy.annotations[1], poolId: 'tree2' }];
  assert.deepEqual(reopened.board.annotations, expected);
  reopened.operate({ type: 'card.patch', id: 'a', patch: { poolId: 'root' } });
  assert.deepEqual(new BoardStore(store.root).board.annotations, expected);
});

test('组说明可无图、单图、跨组引用，按序去重。删除组只将有幸存引用的说明带到新组', t => {
  const store = fixture(t);
  const note = { type: 'annotation.add', id: 'new', poolId: 'side', text: '整组说明', adopted: true };
  store.operate(note);
  store.operate({ ...note, id: 'local', cardIds: ['b'] });
  store.operate({ ...note, id: 'single', cardIds: ['a', 'a', 'b'] });
  assert.deepEqual(store.board.annotations.map(n => n.cardIds), [[], ['b'], ['a', 'b']]);
  const patch = { type: 'annotation.patch', id: 'new' };
  for (const [ids, expected] of [
    [['c'], ['c']], [['a', 'c', 'a'], ['a', 'c']], [[], []], [['b', 'b'], ['b']],
  ]) {
    const result = store.operate({ ...patch, patch: { cardIds: ids } });
    assert.deepEqual(result.annotations[0].cardIds, expected);
  }
  const result = store.operate({ type: 'items.remove', items: [{ kind: 'pool', id: 'side' }] });
  assert.deepEqual(result.annotations, [
    { id: 'single', poolId: 'root', cardIds: ['a'], text: note.text, adopted: true },
  ]);
  assert.deepEqual(new BoardStore(store.root).board, result);
});

test('跨组说明修改文字、引用、移除关联图片和删除说明后，组即时按内容重排', t => {
  const store = fixture(t);
  const owner = store.board.pools.find(p => p.id === 'side');
  const images = store.board.cards.filter(c => c.poolId === owner.id);
  const checkFit = op => {
    const result = store.operate(op);
    const expected = fitPool(owner, images, result.annotations);
    assert.deepEqual(result.pools.find(p => p.id === owner.id), expected.pool);
    assert.deepEqual(result.cards.filter(c => c.poolId === owner.id), images);
  };
  checkFit({ type: 'annotation.add', id: 'new', poolId: owner.id, text: '陈列顺序' });
  checkFit({ type: 'annotation.patch', id: 'new', patch: { cardIds: ['a', 'c', 'd'], text: '长句换行\n'.repeat(20) } });
  for (const id of ['a', 'c', 'd']) checkFit({ type: 'card.remove', id });
  checkFit({ type: 'annotation.remove', id: 'new' });
});

test('CLI 按多选或固定 ID 写回，selected 返回有关说明各一次，保留并发移动', async t => {
  const store = fixture(t);
  store.operate({ type: 'select.many', items: ['b', 'a'].map(id => ({ kind: 'card', id })) });
  const server = createLocalServer(store.root);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = String(server.address().port);
  const env = { ...process.env, MDB_PORT: port, MDB_DATA_DIR: store.root };
  const script = fileURLToPath(new URL('../moodboard.mjs', import.meta.url));
  async function cli(...args) {
    const { stdout } = await promisify(execFile)(process.execPath, [script, ...args], { env, windowsHide: true });
    return JSON.parse(stdout);
  }
  async function op(body) {
    const result = await fetch('http://127.0.0.1:' + port + '/b/default/api/op', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(result.status, 200);
    return result.json();
  }
  try {
    const [first] = await Promise.all([
      cli('annotate', 'selected', '--adopted', '共同构图'),
      op({ type: 'card.patch', id: 'a', patch: { x: 115 } }),
    ]);
    assert.deepEqual(first.annotation, { id: first.id, poolId: 'root', cardIds: ['b', 'a'], text: '共同构图', adopted: true });
    const second = await cli('annotate', 'c, a', '身体朝向');
    assert.deepEqual(second.annotation, { id: second.id, poolId: 'root', cardIds: ['c', 'a'], text: '身体朝向', adopted: false });
    await cli('annotate', 'c,d', '无关的批注');
    const multi = await cli('selected');
    assert.deepEqual(multi.annotations, [first.annotation, second.annotation]);
    assert.equal(multi.items[1].card.x, 115);
    await op({ type: 'select', kind: 'card', id: 'b' });
    assert.deepEqual((await cli('selected')).annotations, [first.annotation]);
    await assert.rejects(cli('annotate', 'selected', '不够两张'), /至少需要两张/);
    await assert.rejects(cli('group-note', 'selected', '不可写到卡片'), /参考组/);
    await assert.rejects(cli('group-note', 'side', '--cards', 'a,', '不可空白'), /用法/);
    await assert.rejects(cli('group-note', 'side', '--cards', 'a,b'), /用法/);
    await op({ type: 'select', kind: 'pool', id: 'side' });
    const group = await cli('group-note', 'selected', '写给这组');
    const cross = await cli('group-note', 'side', '--cards', 'a,b,a', '--adopted', '共同的方向');
    assert.deepEqual(group.annotation, { id: group.id, poolId: 'side', text: '写给这组', adopted: false, cardIds: [] });
    assert.deepEqual(cross.annotation, { id: cross.id, poolId: 'side', text: '共同的方向', adopted: true, cardIds: ['a', 'b'] });
    assert.deepEqual((await cli('selected')).annotations, [group.annotation, cross.annotation]);
    await op({ type: 'select.many', items: [{ kind: 'card', id: 'a' }, { kind: 'pool', id: 'root' }] });
    await assert.rejects(cli('annotate', 'selected', '混选'), /只选择图片/);
    const all = (await cli('board')).annotations;
    assert.equal(all.length, 5);
    assert.deepEqual((await cli('selected')).annotations, all.filter(n => n.id !== group.id));
  } finally {
    await server.stop();
  }
});
