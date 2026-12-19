import test from 'node:test';
import assert from 'node:assert/strict';
import { vocabularyDraft } from '../public/vocabulary-editor.js';
import { boardCustomAspects, commonAspects, objectAspects, suggestedAspects, vocabularyOf } from '../public/lenses.js';

test('编辑旧画板的通用词时，语境合并去重，未确认前原板不变', () => {
  const board = { pools: [], cards: [] };
  const previous = vocabularyOf(board);
  const draft = vocabularyDraft(previous);
  draft.choose(['平面设计', '数字产品']);
  assert.equal(draft.value.favorites.length, 20);
  assert.equal(draft.value.favorites.filter(word => word === '视觉层级').length, 1);
  for (const word of ['交互反馈', '阅读路径', '视觉张力']) assert.ok(draft.value.favorites.includes(word));
  assert.equal(previous.favorites.length, 15);
  assert.deepEqual(previous, { contexts: [], favorites: commonAspects, custom: [] });
  assert.equal(board.vocabulary, undefined);
});

test('改选语境时保留手工增删，清空常用不清自定义词，恢复推荐只看当前语境', () => {
  const draft = vocabularyDraft(vocabularyOf({}));
  draft.choose(['概念设计']);
  draft.set('配色', false);
  draft.set('交互反馈', true);
  draft.set('半透明纸', true);
  draft.choose(['概念设计', '当代艺术']);
  assert.ok(draft.value.favorites.includes('半透明纸'));
  assert.ok(draft.value.favorites.includes('交互反馈'));
  assert.ok(!draft.value.favorites.includes('配色'));
  const reopened = vocabularyDraft(draft.value);
  reopened.choose(['平面设计']);
  assert.ok(!reopened.value.favorites.includes('配色'));
  assert.ok(reopened.value.favorites.includes('交互反馈'));
  reopened.clear();
  assert.deepEqual(reopened.value, { contexts: ['平面设计'], favorites: [], custom: ['半透明纸'] });
  reopened.restore();
  assert.deepEqual(reopened.value.favorites, suggestedAspects(['平面设计']));
  assert.deepEqual(reopened.value.custom, ['半透明纸']);
  reopened.choose([]);
  assert.deepEqual(reopened.value.favorites, commonAspects);
});

test('清空常用后保留当前组和卡片的个别取舍，其他图片不新增标签', () => {
  const vocabulary = { contexts: ['数字产品'], favorites: [], custom: ['扫描底纹'] };
  const card = { decisions: [{ aspect: '角色', mode: 'avoid' }, { aspect: '光线', mode: 'take' }] };
  const group = { referenceTags: { customAspects: ['手撕边缘'], decisions: [{ aspect: '版式', mode: 'take' }] } };
  assert.deepEqual(objectAspects(card, vocabulary), ['角色', '光线']);
  assert.deepEqual(objectAspects(group.referenceTags, vocabulary), ['手撕边缘', '版式']);
  assert.deepEqual(objectAspects({}, vocabulary), []);
  assert.deepEqual(boardCustomAspects({ cards:[card], pools:[group], vocabulary }), ['扫描底纹', '手撕边缘']);
  const draft = vocabularyDraft(vocabulary);
  draft.choose(['游戏设计']);
  assert.deepEqual(draft.value.favorites, suggestedAspects(['游戏设计']));
});
