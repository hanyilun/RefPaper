import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BoardStore, InputError } from '../store.mjs';
import { allAspects, commonAspects, boardCustomAspects, vocabularyOf } from '../public/lenses.js';
import { fitPool } from '../public/pool-layout.mjs';

function board(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-vocabulary-'));
  t.after(() => {
    if (path.dirname(folder) === os.tmpdir() && path.basename(folder).startsWith('mdb-vocabulary-')) {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  return new BoardStore(folder);
}

const empty = { contexts: [], favorites: [], custom: [] };
const design = { contexts: ['数字产品', '平面设计'], favorites: ['视觉层级', '字体语言', '符号系统'], custom: [] };

test('常用标签按画板保存，未设置时读取原始预设，允许手动清空', t => {
  const a = board(t), b = board(t);
  const original = fs.readFileSync(b.file);
  const legacy = new BoardStore(b.root);
  assert.equal(legacy.board.vocabulary, undefined);
  assert.deepEqual(vocabularyOf(legacy.board), { ...empty, favorites: commonAspects });
  a.operate({ type: 'vocabulary.set', vocabulary: design });
  assert.deepEqual(new BoardStore(a.root).board.vocabulary, design);
  assert.deepEqual(fs.readFileSync(b.file), original);
  assert.deepEqual(vocabularyOf(b.board).favorites, commonAspects);
  a.operate({ type: 'vocabulary.set', vocabulary: empty });
  assert.deepEqual(vocabularyOf(new BoardStore(a.root).board), empty);
});

test('常用词按原始键和顺序去重，新增预设不进入自定义词，原有板内自定义词仍能复用', t => {
  const store = board(t);
  store.operate({ type: 'decision.set', kind: 'pool', id: 'root', aspect: '手写笔记', mode: 'take' });
  store.operate({ type: 'vocabulary.set', vocabulary: {
    contexts: [' 平面设计 ', '平面设计', '数字产品'],
    favorites: ['视觉层级', ' 纸边 ', '视觉层级', '纸边', '角色'],
    custom: [' 细线 ', '细线', '视觉层级'],
  } });
  assert.deepEqual(store.board.vocabulary, {
    contexts: ['平面设计', '数字产品'],
    favorites: ['视觉层级', '纸边', '角色'], custom: ['细线', '纸边'],
  });
  store.operate({ type: 'decision.cycle', kind: 'pool', id: 'root', aspect: '视觉层级' });
  assert.deepEqual(store.board.pools[0].referenceTags.customAspects, ['手写笔记']);
  assert.deepEqual(new Set(boardCustomAspects(store.board)), new Set(['细线', '纸边', '手写笔记']));
});

test('词库更新一次重排所有参考组，与卡片移动、图下取舍和组说明独立，过期配置不可覆盖新配置', t => {
  const store = board(t);
  const asset = store.importAsset({ name: '原图', width: 1, height: 1, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' });
  store.operate({ type: 'pool.add', id: 'page', parentId: 'root', x: 1000, y: 0, w: 312, h: 250 });
  store.operate({ type: 'card.add', id: 'photo', poolId: 'page', assetId: asset.id, x: 28, y: 25, w: 220, h: 220 });
  store.operate({ type: 'decision.set', id: 'photo', mode: 'avoid', aspect: '构图', detail: '不沿用对角线' });
  store.operate({ type: 'decision.set', kind: 'pool', id: 'page', mode: 'take', aspect: '构图' });
  store.operate({ type: 'annotation.add', poolId: 'page', text: '手工痕迹', cardIds: ['photo'], adopted: true });
  store.operate({ type: 'pool.fit', id: 'root' });
  const previous = vocabularyOf(store.board);
  const before = store.operate({ type: 'card.patch', id: 'photo', patch: { x: 31, y: 48 } });
  const vocabulary = { ...design, favorites: allAspects };
  const updated = store.operate({ type: 'vocabulary.set', vocabulary, previous });
  assert.equal(updated.revision, before.revision + 1);
  assert.deepEqual(updated.cards, before.cards);
  assert.deepEqual(updated.annotations, before.annotations);
  for (const pool of before.pools) {
    const fitted = fitPool(pool, before.cards.filter(c => c.poolId === pool.id),
      before.annotations.filter(note => note.poolId === pool.id), vocabulary);
    assert.deepEqual(updated.pools.find(p => p.id === pool.id), fitted.pool);
  }
  assert.ok(updated.pools[1].h > before.pools[1].h);
  const file = fs.readFileSync(store.file);
  assert.throws(() => store.operate({ type: 'vocabulary.set', vocabulary: empty, previous }),
    error => error instanceof InputError && error.status === 409);
  assert.deepEqual(fs.readFileSync(store.file), file);
  store.operate({ type: 'vocabulary.set', vocabulary: design, previous: vocabulary });
  const reopened = new BoardStore(store.root);
  assert.deepEqual(reopened.board, store.board);
  assert.deepEqual(reopened.board.cards, before.cards);
  assert.deepEqual(reopened.board.pools[1].referenceTags, before.pools[1].referenceTags);
});

test('错误词库输入和不受支持的字段整次拒绝，不污染画板或预设', t => {
  const store = board(t);
  const before = fs.readFileSync(store.file);
  for (const vocabulary of [
    null, [], {}, { ...design, contexts: ['虚构语境'] }, { ...design, contexts: '数字产品' },
    { ...design, custom: [1] }, { ...design, favorites: [''] }, { ...design, custom: ['字'.repeat(501)] },
    { ...design, settings: {} }, JSON.parse('{"contexts":[],"favorites":[],"custom":[],"__proto__":{"polluted":true}}'),
  ]) {
    assert.throws(() => store.operate({ type: 'vocabulary.set', vocabulary }), InputError);
  }
  assert.deepEqual(fs.readFileSync(store.file), before);
  assert.equal({}.polluted, undefined);
  assert.equal(store.board.vocabulary, undefined);
});
