import './locale-zh.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { categories, contextPresets, additionalGuides, contextHint } from '../public/vocabulary.js';
import { allAspects, commonAspects, aspectGuide, aspectLabel, isPreset } from '../public/lenses.js';

const words = categories.flatMap(category => category.aspects);
function assertInstruction(text) {
  assert.equal(typeof text, 'string');
  assert.ok(text.endsWith('。'), text);
  assert.doesNotMatch(text, /https?:\/\/|[?？\r\n]/i);
}

test('完整词库按九类和专项组织，每词仅出现一次，组名和分类名不进入取舍', () => {
  assert.deepEqual(categories.map(c => c.short), ['造型', '构成', '感知', '信息', '空间', '行为', '媒介', '表达', '系统', '专项']);
  assert.equal(words.length, new Set(words).size);
  assert.deepEqual(new Set(allAspects), new Set(words));
  assert.deepEqual(new Set(words), new Set([...commonAspects, ...additionalGuides.keys()]));
  assert.ok(commonAspects.every(word => !additionalGuides.has(word)));
  for (const category of categories) {
    assert.ok(category.aspects.length);
    assert.ok(!isPreset(category.name) && !isPreset(category.short));
  }
  const special = categories.find(c => c.short === '专项');
  assert.deepEqual(special.aspects, ['角色', '特效']);
  assert.deepEqual(special.aspects.map(aspectLabel), ['角色设计', '特效表现']);
});

test('所有词都有独立的读图指引，近义维度分别关注物性与纹理、部件占比与空间尺度', () => {
  const instructions = words.map(word => aspectGuide(word).instruction);
  assert.equal(instructions.length, new Set(instructions).size);
  instructions.forEach(assertInstruction);
  assert.match(aspectGuide('材料与物性').instruction, /软硬/);
  assert.match(aspectGuide('表面质感').instruction, /颗粒|纹路/);
  assert.match(aspectGuide('比例尺度').instruction, /占比/);
  assert.match(aspectGuide('尺度感').instruction, /参照/);
});

test('九种创作语境各有精简常用项，覆盖所有预设，每个推荐词都有对应读图指引', () => {
  assert.deepEqual(contextPresets.map(c => c.name),
    ['概念设计', '平面设计', '品牌设计', '数字产品', '游戏设计', '摄影与影像', '空间设计', '产品与服装', '当代艺术']);
  const covered = new Set();
  const hierarchyHints = new Set();
  for (const { name, aspects, instruction } of contextPresets) {
    assertInstruction(instruction);
    assert.ok(aspects.length >= 12 && aspects.length <= 16, name);
    assert.equal(aspects.length, new Set(aspects).size);
    assert.ok(aspects.includes('视觉层级'));
    hierarchyHints.add(contextHint('视觉层级', name));
    for (const word of aspects) {
      covered.add(word);
      assertInstruction(contextHint(word, name));
      assert.notEqual(contextHint(word, name), aspectGuide(word).instruction);
    }
  }
  assert.deepEqual(covered, new Set(words));
  assert.equal(hierarchyHints.size, contextPresets.length);
});

test('同一维度随语境补充视角，语境之外保留通用解释，未识别的键不产生额外说明', () => {
  const base = aspectGuide('视觉层级').instruction;
  const mixed = aspectGuide('视觉层级', ['平面设计', '数字产品']).instruction;
  assert.ok(mixed.includes(base));
  assert.ok(mixed.includes(contextHint('视觉层级', '平面设计')));
  assert.ok(mixed.includes(contextHint('视觉层级', '数字产品')));
  assert.ok(!mixed.includes(contextHint('视觉层级', '游戏设计')));
  assert.equal(aspectGuide('视觉层级').instruction, base);
  assert.equal(contextHint('未知维度', '当代艺术'), '');
  assert.equal(contextHint('构图', '未知语境'), '');
  assert.equal(contextHint('toString', '数字产品'), '');
  assert.equal(contextHint('版式', '__proto__'), '');
  assertInstruction(contextHint('角色', '概念设计'));
  assertInstruction(contextHint('特效', '游戏设计'));
});
