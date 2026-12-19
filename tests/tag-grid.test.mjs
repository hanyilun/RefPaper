import './locale-zh.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { allAspects, commonAspects, groupedAspects, objectAspects } from '../public/lenses.js';
import { aspectGridLayout, cardFooterHeight, fitPool, poolFooterHeight, poolTagPanelWidth,
  POOL_HEADER, POOL_PADDING, POOL_TAG_HEADING, POOL_TAG_BOTTOM, tagPanelHeight, tagPanelLayout, tagPanelMetrics } from '../public/pool-layout.mjs';

test('窄卡在同一列数下保留预设标签的顺序和行数', () => {
  for (const width of [220, 221, 248, 290, 317.9, 318, 318.1, 331.99]) {
    const grid = aspectGridLayout(commonAspects, width);
    assert.equal(grid.columns, 3, `宽度 ${width}`);
    assert.deepEqual(grid.spans, commonAspects.map(() => 1));
    assert.equal(grid.rows, Math.ceil(commonAspects.length / 3));
  }
  for (const width of [332, 332.01]) {
    const grid = aspectGridLayout(commonAspects, width);
    assert.equal(grid.columns, 4);
    assert.equal(grid.rows, Math.ceil(commonAspects.length / 4));
  }
});

test('自定义长标签按顺序跨列，特别长的标签独占一行', () => {
  const labels = ['光线', '人物与背景的呼应', '构图', '层层叠叠的空间关系'.repeat(5), '配色'];
  assert.deepEqual(aspectGridLayout(labels, 220), {
    columns: 3,
    spans: [1, 2, 1, 3, 1],
    rows: 4,
    free: 2,
  });
});

test('网格只计算最后一行的空格，不占用长标签跨行时留下的空隙', () => {
  for (const [width, free] of [[220, 0], [332, 1], [600, 0]]) {
    const layout = aspectGridLayout(commonAspects, width);
    assert.equal(layout.free, free);
    const filled = [...commonAspects, ...Array(free).fill('自定')];
    assert.equal(aspectGridLayout(filled, width).free, 0);
  }
  assert.equal(aspectGridLayout(['构图', '光线', '长标题'.repeat(5)], 220).free, 0);
});

test('宽卡标签区有最大行宽，跨列与行数不随原图继续增大', () => {
  const labels = [...commonAspects, '画面前后层次的相互呼应'];
  const capped = aspectGridLayout(labels, 600);
  assert.equal(capped.columns, 5);
  assert.equal(capped.spans.at(-1), 2);
  assert.equal(capped.rows, Math.ceil((commonAspects.length + 2) / 5));
  for (const width of [601, 1080, 2400]) {
    assert.deepEqual(aspectGridLayout(labels, width), capped);
    assert.equal(tagPanelHeight({ customAspects: labels }, width),
      tagPanelHeight({ customAspects: labels }, 600));
  }
});

test('分栏标签按分类整体换栏，标题和工具行不挤占词宽，额外取舍与长词可见', () => {
  const { maxWidth, inset, top, bottom, toolsGap, toolsHeight, rowHeight, rowGap } = tagPanelMetrics;
  const custom = '水洗钴蓝'.repeat(21);
  const tags = { decisions: [{ aspect: '角色', mode: 'avoid' }, { aspect: custom, mode: 'take' }] };
  for (const width of [218, 220, 250, 318, 332, 399.99, 400, 412, 516, 600, 900]) {
    for (const favorites of [[], ['光线'], commonAspects, allAspects]) {
      const vocabulary = { favorites, contexts: [], custom: [] };
      const layout = tagPanelLayout(tags, width, vocabulary);
      const { columns, gap, label, space, height } = layout;
      const max = (Math.min(maxWidth, width) - 2 * inset - (columns.length - 1) * gap) / columns.length - label;
      const keys = [];
      let rows = 0;
      for (const column of columns) {
        let count = 0;
        for (const section of column) {
          assert.equal(section.short.length, 2);
          for (const line of section.lines) {
            assert.ok(line.length);
            const used = line.reduce((n, word) => n + word.length, 0) + (line.length - 1) * space;
            assert.ok(used <= max);
            keys.push(...line.map(word => word.aspect));
            count++;
          }
        }
        rows = Math.max(count, rows);
      }
      assert.deepEqual(keys, groupedAspects(objectAspects(tags, vocabulary)).flatMap(c => c.aspects));
      assert.equal(keys.filter(word => word === '角色').length, 1);
      assert.equal(keys.at(-1), custom);
      assert.equal(height, top + rows * rowHeight + (rows - 1) * rowGap + toolsGap + toolsHeight + bottom);
      assert.equal(tagPanelHeight(tags, width, vocabulary), height);
    }
  }
});

test('通用词在宽栏均分，在窄栏顺序排版，清空常用后保留可添加的工具行', () => {
  assert.equal(tagPanelLayout({}, 218).columns.length, 1);
  assert.equal(tagPanelLayout({}, 516).columns.length, 2);
  const empty = tagPanelLayout({}, 318, { favorites: [] });
  assert.equal(empty.rows, 0);
  assert.ok(empty.height >= tagPanelMetrics.toolsHeight + tagPanelMetrics.rowHeight);
});

test('参考组页脚与卡片使用同一标签布局，历史组标签不占据新页脚', () => {
  const width = poolTagPanelWidth(350);
  const long = '共同使用的长标签'.repeat(5);
  const pool = { w: 350, parentId: null, customAspects: [long], decisions: [{ aspect: long, mode: 'take' }] };
  const chrome = POOL_TAG_HEADING + POOL_TAG_BOTTOM + POOL_TAG_HEADING + 36 + 10;
  assert.equal(width, 350 - 2 * POOL_PADDING);
  assert.equal(poolFooterHeight(pool), chrome + tagPanelHeight({}, width));
  pool.referenceTags = { customAspects: [long] };
  assert.equal(poolFooterHeight(pool), chrome + tagPanelHeight({ customAspects: [long] }, width));
  assert.ok(poolFooterHeight(pool) > chrome + tagPanelHeight({}, width));
});

test('组页脚按拼贴撑开的最终宽度换行，保留图片世界位置与组内边距', () => {
  const pool = { id: 'g', parentId: null, x: 80, y: 40, w: 250, h: 200 };
  const card = { w: 461, h: 297, x: -45, y: 11 };
  const first = fitPool(pool, [card]);
  const desiredLeft = pool.x + card.x, desiredTop = pool.y + card.y;
  const expanded = fitPool({ ...first.pool, referenceTags: { customAspects: ['加长用语'.repeat(30)] } }, first.cards);
  for (const result of [first, expanded]) {
    const p = result.pool, c = result.cards[0];
    assert.equal(p.x + c.x, desiredLeft);
    assert.equal(p.y + c.y, desiredTop);
    const footerStarts = p.h - poolFooterHeight(p);
    assert.equal(footerStarts - (POOL_HEADER + c.y + c.h + cardFooterHeight(c)), POOL_PADDING + 2);
    assert.deepEqual(fitPool(p, result.cards), result);
  }
  assert.ok(expanded.pool.h > first.pool.h);
});
