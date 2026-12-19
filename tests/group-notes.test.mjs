import test from 'node:test';
import assert from 'node:assert/strict';
import { noteOwner, notesForGroup, adoptedNotesForGroup } from '../public/group-notes.mjs';
import { fitPool, poolFooterLayout, POOL_PADDING, cardFooterHeight, POOL_HEADER } from '../public/pool-layout.mjs';

const board = {
  pools: [{ id: 'root' }, { id: 'a', parentId: 'root' }, { id: 'b', parentId: 'root' }, { id: 'other' }],
  cards: [{ id: 'first', poolId: 'a' }, { id: 'second', poolId: 'b' }, { id: 'third', poolId: 'other' }],
};

test('从多选卡片推断归组时就近查找。无共同父组时尊重第一张有效引用', () => {
  assert.equal(noteOwner(board, { cardIds: ['second', 'first'] }), 'root');
  assert.equal(noteOwner(board, { cardIds: ['missing', 'second', 'third'] }), 'b');
  assert.equal(noteOwner(board, { poolId: 'a', cardIds: ['second', 'third'] }), 'a');
  assert.equal(noteOwner(board, { cardIds: [] }), undefined);
  const loop = { ...board, pools: [{id: 'a', parentId: 'b'}, {id: 'b', parentId: 'a'}] };
  assert.equal(noteOwner(loop, { cardIds: ['second', 'first'] }), 'b');
});

test('纯文字、旧批注和单图说明同组展示，过滤损坏引用，保留原始数据', () => {
  const data = { ...board, annotations: [
    { poolId: 'root', text: '纯文字', adopted: true },
    { poolId: 'root', text: '待定', cardIds: ['second'] },
    { text: '旧说明', cardIds: ['second', 'first', 'second', 'missing'], adopted: true },
    { text: '丢失一张图', cardIds: ['first', 'missing'], adopted: true },
    null, { text: {}, poolId: 'root', adopted: true }
  ] };
  const snapshot = structuredClone(data);
  assert.deepEqual(notesForGroup(data, 'root').map(n => n.text), ['纯文字', '待定', '旧说明']);
  assert.deepEqual(adoptedNotesForGroup(data, 'root').map(n => n.cardIds), [[], ['second', 'first']]);
  assert.deepEqual(notesForGroup(data, 'a'), []);
  assert.deepEqual(data, snapshot);
});

test('组说明与标签宽度可从单列切换到双列，保留卡片位置和底部间距', () => {
  for (const w of [254, 350, 556, 753, 754, 790, 900, 1122, 2400]) {
    const p = { id: 'g', x: -1, y: 1, w, h: 250 };
    const c = { x: 16, y: 16, w: 220, h: 330 };
    for (const notes of [[], [{text:'一行说明'}], [{text:'很长的说明\n'.repeat(120)}]]) {
      const result = fitPool(p, [c], notes);
      const layout = poolFooterLayout(result.pool, w, notes);
      const total = layout.split ? layout.tags + layout.description + layout.gap : Math.max(layout.tags, layout.description);
      assert.ok(total <= w - 2 * POOL_PADDING);
      assert.equal(layout.split, w >= 754);
      assert.ok(layout.noteHeight < 250);
      assert.equal(result.pool.h - layout.height, POOL_HEADER + c.y + c.h + cardFooterHeight(c) + POOL_PADDING + 2);
      assert.deepEqual(result.cards, [c]);
      assert.deepEqual(fitPool(result.pool, result.cards, notes), result);
    }
  }
});
