import './locale-zh.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { boardPrints, groupDirections, proofGroupNotes } from '../public/proofs.js';
import { proofRows } from '../public/proof-rows.mjs';

test('印样与简报共用图号，原图移出资料库后仍能定位各自的卡片', () => {
  const board = {
    pools: [{ id: 'a', title: '构图' }, { id: 'b', title: '光影' }],
    assets: [
      { id: 'p', url: '/assets/p', name: 'x', width: 500, height: 800, inLibrary: false },
      { id: 'q', url: '/assets/q', name: 'y', width: 800, height: 500 },
    ],
    cards: [
      { id: '1', assetId: 'p', poolId: 'b', decisions: [{ aspect: '光线', mode: 'avoid' }] },
      { id: '2', assetId: 'q', poolId: 'b' },
      { id: '3', assetId: 'p', poolId: 'a', decisions: [{ aspect: '构图', mode: 'take' }] },
    ],
  };
  const original = structuredClone(board);
  const items = boardPrints(board);
  assert.deepEqual(items.map(p => [p.id, p.label, p.number, p.group]), [
    ['1','图 1',1,'光影'], ['2','图 2',2,'光影'], ['3','图 1',1,'构图'],
  ]);
  assert.equal(items[0].src, items[2].src);
  assert.equal(items[0].ratio, .625);
  assert.equal(items[2].card.decisions[0].mode, 'take');
  assert.deepEqual(board, original);
});

test('空父组的取舍也进入子组印样，沿用来源只在没有局部覆盖时保留', () => {
  const parent = { id: 'a', title: '母题', referenceTags: { decisions: [
    { aspect: '构图', mode: 'take' }, { aspect: '光线', mode: 'avoid', detail: '顶光' },
  ] } };
  const child = { id: 'b', parentId: 'a', referenceTags: { decisions: [{ aspect: '构图', mode: 'avoid' }] } };
  assert.deepEqual(groupDirections([parent, child], child), [
    { aspect: '构图', mode: 'avoid', origin: '' },
    { aspect: '光线', mode: 'avoid', detail: '顶光', origin: '母题' },
  ]);
});

test('印样仅显示已采用的组说明，跨组引用保留顺序，重复原图仍可定位单张卡片', () => {
  const board = {
    pools: [{id: 'root'}, { id: 'a', parentId: 'root', title: '构图' }, { id: 'b', parentId: 'root', title: '光线' }],
    cards: [
      { id: '1', assetId: 'p', poolId: 'a' },
      { id: '2', assetId: 'q', poolId: 'a' },
      { id: '3', assetId: 'p', poolId: 'b' },
    ],
    annotations: [
      { poolId: 'root', cardIds: [], text: '全组说明', adopted: true },
      { cardIds: ['3', '1', '3'], text: '同图两种用法', adopted: true },
      { poolId: 'a', cardIds: ['2'], text: '说明里的一张图', adopted: true },
      { poolId: 'b', cardIds: ['3'], text: '暂不采用', adopted: false },
    ],
  };
  assert.deepEqual(proofGroupNotes(board, 'root'), [
    { text: '全组说明', refs: [] },
    { text: '同图两种用法', refs: [
      { id: '3', label: '图 1 / 2', title: '图 1 / 2 · 光线' },
      { id: '1', label: '图 1 / 1', title: '图 1 / 1 · 构图' },
    ] },
  ]);
  assert.deepEqual(proofGroupNotes(board, 'a'), [
    { text: '说明里的一张图', refs: [{ id: '2', label: '图 2', title: '图 2 · 构图' }] },
  ]);
  assert.deepEqual(proofGroupNotes(board, 'b'), []);
});

test('不同宽度的印样行完整容纳横竖图，无溢出、重复或遗漏', () => {
  const ratios = [.65, 1, 1, .8, .79, .8, 1, .55, .99, .62, .8, .6, .55, .8, 3.5];
  for (const width of [140, 188, 246, 384, 512, 696, 820, 1032, 1307.2, 2060]) {
    for (const gap of [7, 17]) {
      const rows = proofRows(ratios, width, gap);
      let i = 0;
      for (const { count, height } of rows) {
        assert.ok(count > 0 && height > 0);
        const row = ratios.slice(i, i + count);
        assert.ok(row.reduce((n, aspect) => n + height * aspect, 0) + (count - 1) * gap <= width);
        i += count;
      }
      assert.equal(i, ratios.length);
    }
  }
  assert.deepEqual(proofRows([], 1200, 17), []);
  assert.deepEqual(proofRows(ratios, 0, 17), []);
});
