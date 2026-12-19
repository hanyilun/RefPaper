import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogActions, contexts, markedWords, recommendationCounts, toggleContext } from '../public/catalog-actions.js';
import { commonAspects, suggestedAspects, vocabularyOf } from '../public/lenses.js';
import { contextSketch } from '../public/context-sketches.js';

function fixture() {
  const board = { revision: 1 };
  let rejectWrite = false;
  const actions = createCatalogActions({
    getBoard: () => board,
    async mutate(type, payload) {
      assert.equal(type, 'vocabulary.set');
      await Promise.resolve();
      assert.deepEqual(payload.previous, vocabularyOf(board));
      if (rejectWrite) { rejectWrite = false; throw new Error('写入失败'); }
      board.vocabulary = structuredClone(payload.vocabulary);
      board.revision++;
    },
    changed() {},
  });
  actions.sync();
  return { actions, board, failOnce() { rejectWrite = true; } };
}

test('语境索引有独立线描，悬停预览不保存，共同推荐按语境计数', () => {
  assert.equal(new Set(contexts.map(c => contextSketch(c.name))).size,10);
  const {actions, board} = fixture();
  assert.deepEqual(actions.preview('数字产品'), suggestedAspects(['数字产品']));
  assert.equal(board.vocabulary,undefined);
  assert.equal(actions.canUndo,false);
  const pair = toggleContext(['平面设计'],'数字产品');
  const counts = recommendationCounts(pair);
  assert.equal(counts.get('视觉层级'),2);
  assert.equal(counts.get('交互反馈'),1);
  assert.equal(counts.size,20);
  assert.deepEqual(toggleContext(pair, '平面设计'),['数字产品']);
  assert.deepEqual(toggleContext(pair, '通用'),[]);
  assert.deepEqual(pair,['平面设计','数字产品']);
});

test('连续点击按顺序保存，交集中的手动选择在切换和回退后仍保留', async () => {
  const {actions,board} = fixture();
  await Promise.all([actions.pin('交互反馈'),actions.choose('数字产品'),actions.choose('概念设计')]);
  assert.deepEqual(board.vocabulary.contexts,['数字产品','概念设计']);
  assert.equal(board.vocabulary.favorites.filter(w=>w==='交互反馈').length,1);
  await actions.choose('数字产品');
  assert.ok(board.vocabulary.favorites.includes('交互反馈'));
  await actions.undo();
  await actions.undo();
  await actions.choose('通用');
  assert.deepEqual(board.vocabulary.favorites,[...commonAspects,'交互反馈']);
  await actions.clear();
  assert.deepEqual(board.vocabulary.favorites,[]);
  await actions.restore();
  assert.deepEqual(board.vocabulary.favorites,commonAspects);
  await actions.undo();
  assert.deepEqual(board.vocabulary.favorites,[]);
});

test('词库写入失败可重试，画布变更与词库回退独立，其他窗口改动词库后不覆盖', async () => {
  const {actions,board,failOnce} = fixture();
  failOnce();
  await assert.rejects(actions.pin('书页边缘'),/写入失败/);
  assert.equal(actions.canUndo,false);
  await actions.pin('书页边缘');
  assert.deepEqual(board.vocabulary.custom,['书页边缘']);
  const old = board.revision;
  await actions.pin('书页边缘');
  assert.equal(board.revision,old);
  board.revision++;
  actions.sync();
  assert.ok(actions.canUndo);
  board.vocabulary.favorites = ['构图'];
  actions.sync();
  assert.equal(actions.canUndo,false);
  await actions.undo();
  assert.deepEqual(board.vocabulary.favorites,['构图']);
});

test('已标记按显式取舍去重，排除备注、常用、历史选择和未表态的词', () => {
  const take = aspect => ({aspect, mode:'take'});
  const marked = markedWords({
    pools:[{ decisions:[take('构图')], referenceTags:{decisions:[take('配色')]}}],
    cards:[{tags:['取景'], decisions:[take('配色'),{aspect:'时间结构',mode:'clear'},{aspect:'纸纤维',mode:'avoid'}]}],
  });
  assert.deepEqual([...marked],['配色','纸纤维']);
});
