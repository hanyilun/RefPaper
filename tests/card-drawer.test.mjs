import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARD_CAPTION, cardFooterHeight, cardMarkLayout, fitPool, noteHeight,
  poolTagPanelWidth, tagPanelHeight, tagPanelMetrics,
} from '../public/pool-layout.mjs';
import { boardCustomAspects, commonAspects, inheritedAspects, objectAspects, resolveAspectInput } from '../public/lenses.js';
import { drawerVertical } from '../public/card-tags.js';

const choose = (aspect, mode = 'take') => ({ aspect, mode });

test('悬停整张卡片时，标签纸优先贴在照片外侧', () => {
  const view = { top: 40, bottom: 720 };
  const card = { top: 400, bottom: 705 };
  assert.equal(drawerVertical(view, card, 665, 300, true, 470).side, true);
  const up = drawerVertical(view, card, 665, 300, false, 470);
  assert.ok(up.up);
  assert.equal(up.anchor, card.top);
  for (const y of [100, 165, 298]) {
    const down = drawerVertical(view, {top:100, bottom:300}, 268, 300, true, y);
    assert.equal(down.anchor, 300);
    assert.ok(!down.up && !down.side);
  }
});

test('放大到卡片四边都在视口外时，标签纸仍在视口内并避开指针', () => {
  const view = { top: 40, bottom: 720 };
  const card = { top: -250, bottom: 1250 };
  for (const y of [41, 180, 390, 716]) {
    const {anchor, maxHeight, up} = drawerVertical(view, card, 1218, 480, false, y);
    assert.ok(maxHeight >= 190);
    assert.ok(up ? anchor < y && anchor - maxHeight >= view.top : anchor > y && anchor + maxHeight <= view.bottom);
  }
});

test('已有同名自定义词并入「表达态度」预设，保留组的具体说明与卡片自己的取舍', () => {
  const aspect = '表达态度';
  const decision = { ...choose(aspect), detail: '平静地记录异常。' };
  const group = { id: 'g', referenceTags: { decisions: [decision], customAspects: [aspect] } };
  const card = { poolId: 'g', w: 220, decisions: [choose(aspect, 'avoid')], customAspects: [aspect, '静默'] };
  for (const item of [group.referenceTags, card]) {
    assert.equal(objectAspects(item).filter(tag => tag === aspect).length, 1);
    assert.equal(resolveAspectInput(item, ' 表达态度 '), aspect);
  }
  assert.deepEqual(boardCustomAspects({ pools: [group], cards: [card] }), ['静默']);
  assert.deepEqual(inheritedAspects([group], card.poolId).get(aspect).decision, decision);
  assert.deepEqual(cardMarkLayout(card).aspects, [aspect]);
  assert.equal(card.decisions[0].mode, 'avoid');
});

test('本图未作取舍时，完整词库和自定义词都不挤占卡片下面的纸面', () => {
  const group = { id: 'g', x: 0, y: 0, w: 260, h: 150, referenceTags: { decisions: [choose('构图')] } };
  const card = { poolId: 'g', x: 18, y: 16, w: 220, h: 320 };
  const unused = { ...card, customAspects: ['很长的自定义标签'.repeat(4)], decisions: [] };
  assert.equal(cardFooterHeight(card), CARD_CAPTION);
  assert.equal(cardFooterHeight(unused), CARD_CAPTION);
  assert.deepEqual(cardMarkLayout(unused).aspects, []);
  assert.deepEqual(fitPool(group, [card]).pool, fitPool(group, [unused]).pool);
  assert.ok(tagPanelHeight(group.referenceTags, poolTagPanelWidth(group.w)) > CARD_CAPTION);
});

test('本图仅保留借用和避开的标记，卡片备注仍独立计高', () => {
  const card = {
    w: 220, notes: [{ text: '留住人物的日常姿态。' }],
    decisions: [choose('配色', 'avoid'), choose('光线'), choose('媒介语言', 'clear'), choose('颗粒')],
  };
  const layout = cardMarkLayout(card);
  assert.deepEqual(layout.aspects, ['配色', '光线', '颗粒']);
  assert.equal(layout.height, tagPanelMetrics.rowHeight + tagPanelMetrics.bottom);
  assert.equal(cardFooterHeight(card), CARD_CAPTION + noteHeight(card) + layout.height);
  const cleared = { ...card, decisions: [] };
  assert.equal(cardFooterHeight(cleared), CARD_CAPTION + noteHeight(card));
});

test('在极窄到大幅卡片上，取舍换行与长标签跨列都不挤出页脚', () => {
  const { rowHeight, rowGap, bottom } = tagPanelMetrics;
  const long = '材料与人物之间的关系'.repeat(5);
  for (const width of [48, 219, 220, 250, 331.99, 332, 333, 499, 599.99, 600, 800]) {
    const card = { w: width, decisions: [...commonAspects, long, '光晕'].map(name => choose(name)) };
    const { columns, spans, height } = cardMarkLayout(card);
    assert.equal(spans.at(-2), columns);
    const rows = Math.ceil(commonAspects.length / columns) + 2;
    assert.equal(height, rowHeight * rows + rowGap * (rows - 1) + bottom);
    assert.equal(cardFooterHeight(card), CARD_CAPTION + height);
  }
});
