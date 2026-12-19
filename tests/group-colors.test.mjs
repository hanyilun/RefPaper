import assert from 'node:assert/strict';
import test from 'node:test';
import { groupColors } from '../public/group-colors.mjs';

const pool = (id, parentId = null) => Object.freeze({ id, parentId });
const colors = groups => groupColors(new Map(groups.map(p => [p.id, p])));

test('the same top-level branch and all its descendants keep their ink as the board changes', () => {
  const root = pool('root'), branch = pool('A', root.id), nested = pool('B', branch.id), leaf = pool('C', nested.id);
  const other = pool('Z', root.id);
  const initial = colors([branch, nested, root, leaf]);
  const updated = colors([leaf, other, root, { ...branch, title: 'new title', x: 31 }, nested]);
  assert.deepEqual(initial.get(root.id), { level: 'root', tone: 'forest' });
  assert.equal(initial.get(branch.id).level, 'branch');
  assert.notEqual(initial.get(branch.id).tone, 'forest');
  assert.notEqual(updated.get(branch.id).tone, updated.get(other.id).tone);
  for (const child of [nested, leaf]) {
    assert.deepEqual(initial.get(child.id), { level: 'nested', tone: initial.get(branch.id).tone });
    assert.deepEqual(updated.get(child.id), initial.get(child.id));
  }
});

test('siblings exhaust and reuse the five inks evenly without changing older siblings on append', () => {
  const root = pool('root');
  const groups = [root];
  let previous = colors(groups);
  const totals = new Map();
  for (let i = 1; i <= 13; i++) {
    const added = pool('sibling' + i, root.id);
    groups.push(added);
    const next = colors(groups);
    for (const [id, before] of previous) assert.deepEqual(next.get(id), before);
    const { tone } = next.get(added.id);
    totals.set(tone, (totals.get(tone) || 0) + 1);
    assert.equal(totals.size, Math.min(5, i));
    assert.ok(Math.max(...totals.values()) - Math.min(...totals.values()) <= 1);
    previous = next;
  }
  const removed = colors(groups.slice(0, -1));
  for (const [id, color] of removed) assert.deepEqual(color, previous.get(id));
});

test('multiple roots, missing ancestors and cyclic legacy records render without modifying the board', () => {
  const orphan = pool('orphan', 'obsolete'), first = pool('first'), branch = pool('child', orphan.id);
  const a = pool('a', 'b'), b = pool('b', 'a');
  const result = colors([orphan, first, a, b, branch]);
  for (const root of [first, orphan, a, b]) assert.deepEqual(result.get(root.id), { level: 'root', tone: 'forest' });
  assert.equal(result.get(branch.id).level, 'branch');
  assert.equal(orphan.parentId, 'obsolete');
  assert.equal(colors([]).size, 0);
});
