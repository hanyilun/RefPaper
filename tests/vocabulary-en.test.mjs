import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { terms, contextText, hints, categoryNames, sources } from '../public/vocabulary-en.js';

process.env.MOODBOARD_LANG = 'en';
const { allAspects, aspectGuide, aspectLabel, resolveAspectInput, groupedAspects } = await import('../public/lenses.js');
const { contextLabel, contextPresets, contextHint } = await import('../public/vocabulary.js');
const { fitPool, layoutForDisplay } = await import('../public/pool-layout.mjs');

test('English labels round-trip to the original keys, including legacy custom tags', () => {
  assert.equal(aspectLabel('视觉张力'), 'Visual tension');
  assert.equal(resolveAspectInput({}, '  VISUAL TENSION  '), '视觉张力');
  for (const aspect of allAspects) {
    assert.equal(resolveAspectInput({}, aspectLabel(aspect)), aspect);
  }
  for (const custom of ['Rhythm', '角色设计', 'Copper foil', '冷白光']) {
    const item = { customAspects: [custom] };
    assert.equal(resolveAspectInput(item, aspectLabel(custom)), custom);
  }
  assert.equal(groupedAspects(['冷白光'])[0].name, 'Custom tags');
  assert.equal(contextLabel('摄影与影像'), 'Photo & film');
});

test('English instructions, sources and contextual hints cover the Chinese vocabulary', () => {
  const original = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `
    import { allAspects, aspectGuide } from './public/lenses.js';
    import { categories, contextHint, contextPresets } from './public/vocabulary.js';
    console.log(JSON.stringify({
      categories: categories.map(c => c.name),
      sources: allAspects.filter(key => aspectGuide(key).source),
      hints: contextPresets.map(c => [c.name, allAspects.filter(key => contextHint(key, c.name))])
    }));
  `], { cwd: new URL('..', import.meta.url), env: { ...process.env, MOODBOARD_LANG: 'zh' } }));
  assert.deepEqual(new Set(categoryNames.keys()), new Set(original.categories));
  assert.deepEqual(new Set(sources.keys()), new Set(original.sources));
  assert.deepEqual(new Set(terms.keys()), new Set(allAspects));
  assert.equal(contextText.size, contextPresets.length + 1);
  for (const [name, keys] of original.hints) {
    assert.deepEqual(new Set(hints.get(name).keys()), new Set(keys));
    for (const key of keys) {
      const hint = contextHint(key, name);
      assert.ok(hint.trim());
      assert.ok(aspectGuide(key, [name]).instruction.includes(hint));
    }
  }
  const values = [terms, sources, categoryNames, contextText, ...hints.values()].flatMap(map => [...map.values()]);
  assert.doesNotMatch(JSON.stringify(values), /\p{Script=Han}/u);
});

test('English rendering only expands a tight group in the browser and leaves persisted geometry intact', async () => {
  const pool = { id: 'p', x: 0, y: 0, w: 260, h: 150 };
  const card = { poolId: pool.id, x: 20, y: 12, w: 220, h: 160 };
  const fitted = fitPool(pool, [card]);
  const board = { pools: [fitted.pool], cards: fitted.cards, annotations: [] };
  const original = structuredClone(board);
  assert.equal(layoutForDisplay(board), board);
  globalThis.document = {};
  try {
    const browser = await import('../public/pool-layout.mjs?browser');
    const rendered = browser.layoutForDisplay(board);
    assert.ok(rendered.pools[0].h > original.pools[0].h);
    assert.deepEqual(rendered.pools[0].base, original.pools[0].base);
    assert.deepEqual(rendered.cards, original.cards);
    assert.deepEqual(board, original);
  } finally {
    delete globalThis.document;
  }
});
