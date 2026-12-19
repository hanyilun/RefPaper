import test from 'node:test';
import assert from 'node:assert/strict';
import { allAspects, isPreset } from '../public/lenses.js';
import { referencesForWord, relatedWords } from '../public/word-study.js';

const word = '媒介语言';
const choice = (mode, aspect = word) => ({ mode, aspect });
const group = (id, parentId, ...decisions) => ({ id, parentId, referenceTags: { decisions } });
const card = (id, poolId, ...decisions) => ({ id, assetId: 'shared', poolId, decisions });

test('词库按卡片用法计数，卡片取舍优先，其次沿用最近的明确取舍', () => {
  const a = group('a', null, choice('take'));
  const b = group('b', 'a', choice('avoid'));
  const c = group('c', 'b', choice('clear'), choice('take', '明暗关系'));
  const unrelated = group('other', null);
  const cards = [card('1', 'a'), card('2', 'b', choice('take')), card('3', 'c'),
    card('4', 'c', choice('clear')), card('5', 'other'), card('6', 'other', choice('avoid'))];
  const board = { pools: [c, a, unrelated, b], cards, vocabulary: { favorites: [], contexts: ['平面设计'] } };
  const before = structuredClone(board);
  assert.deepEqual(referencesForWord(board, word), {
    pools: [{ pool: a, mode: 'take' }, { pool: b, mode: 'avoid' }],
    cards: [
      { card: cards[0], mode: 'take', sourcePoolId: 'a' },
      { card: cards[1], mode: 'take', sourcePoolId: null },
      { card: cards[2], mode: 'avoid', sourcePoolId: 'b' },
      { card: cards[3], mode: 'avoid', sourcePoolId: 'b' },
      { card: cards[5], mode: 'avoid', sourcePoolId: null },
    ],
  });
  assert.deepEqual(board, before);
});

test('词库只取实际取舍，不把观察、常用、旧存档标签或失效状态当作判断', () => {
  const old = { id: 'old', decisions: [choice('take')], tags: [word], customAspects: [word] };
  const empty = group('empty', null, choice('avoid'));
  const board = {
    cards: [{ ...card('1', 'old', choice('later')), tags: [word] }, card('2', 'missing')],
    pools: [old, empty],
    vocabulary: { contexts: [], favorites: [word] },
  };
  assert.deepEqual(referencesForWord(board, word), { cards: [], pools: [{ pool: empty, mode: 'avoid' }] });
  assert.deepEqual(referencesForWord(board, '表面质感'), { cards: [], pools: [] });
});

test('同名的预设显示名和旧自定义词按原始键分开，循环父组也可退出', () => {
  const a = group('a', 'b', choice('avoid', '角色设计'));
  const b = group('b', 'a');
  const c = card('1', 'b', choice('take', '角色'));
  const board = { pools: [a, b], cards: [c] };
  assert.deepEqual(referencesForWord(board, '角色设计').cards, [{ card: c, mode: 'avoid', sourcePoolId: a.id }]);
  assert.deepEqual(referencesForWord(board, '角色').cards, [{ card: c, mode: 'take', sourcePoolId: null }]);
  assert.deepEqual(referencesForWord(board, '光线'), { cards: [], pools: [] });
});

test('相关词覆盖所有预设，可以跨分类跳转，自定义词不编造关系', () => {
  for (const item of allAspects) {
    const related = relatedWords(item);
    assert.ok(related.length >= 2, item);
    assert.equal(new Set(related).size, related.length);
    assert.ok(related.every(other => other !== item && isPreset(other)));
  }
  assert.deepEqual(relatedWords(word), ['成像特征', '制作工艺', '表面质感', '完成度']);
  assert.ok(relatedWords('视觉张力').includes('语境关系'));
  assert.deepEqual(relatedWords('自定义词'), []);
  assert.deepEqual(relatedWords('constructor'), []);
});
