import assert from 'node:assert/strict';
import test from 'node:test';
import { childAt, connectionRoutes, placeChildNear } from '../public/connection-geometry.mjs';

const root = { id: 'root', x: 100, y: 100, w: 400, h: 240 };
const child = (id, x, y, w = 300, h = 200) => ({ id, parentId: 'root', x, y, w, h });

test('connections use the facing edges in all four directions and disappear under overlapping sheets', () => {
  const left = child('L', -400, 100), right = child('R', 640, 100);
  const above = child('A', 100, -240), below = child('B', 100, 500);
  const overlap = child('O', 200, 175);
  const routes = new Map(connectionRoutes([root, left, right, above, below, overlap]).map(r => [r.childId, r]));
  assert.equal(routes.size, 4);
  assert.deepEqual([routes.get('L').start.x, routes.get('L').end.x], [100, -100]);
  assert.deepEqual([routes.get('R').start.x, routes.get('R').end.x], [500, 640]);
  assert.deepEqual([routes.get('A').start.y, routes.get('A').end.y], [100, -40]);
  assert.deepEqual([routes.get('B').start.y, routes.get('B').end.y], [340, 500]);
});

test('a spread of siblings gets distinct origins in visual order independent of document order', () => {
  const children = [child('third', 800, 940), child('first', -350, 900), child('second', 225, 920)];
  const routes = connectionRoutes([root, ...children]);
  assert.deepEqual(routes.map(r => r.childId), ['first', 'second', 'third']);
  assert.ok(routes.every(r => r.start.y === 340));
  assert.ok(routes[0].start.x < routes[1].start.x && routes[1].start.x < routes[2].start.x);
  assert.deepEqual(routes, connectionRoutes([root, ...children.reverse()]));
});

test('the pencil line bows in open space, easing flat through a tight gap', () => {
  // At the midpoint of a quadratic, one half of the control point's offset is visible.
  const midpointBow = route => {
    const match = / Q (\S+) (\S+) /.exec(route.d);
    assert.ok(match, 'a quadratic pencil stroke');
    return (Number(match[2]) - (route.start.y + route.end.y) / 2) / 2;
  };
  const page = child('page', 920, 100, 400, 240);
  const [open] = connectionRoutes([root, page]);
  assert.ok(midpointBow(open) > 10 && midpointBow(open) < 40);

  const obstacle = { id: 'other', x: 630, y: open.start.y + 9, w: 120, h: 80 };
  const [tight] = connectionRoutes([root, page, obstacle]);
  assert.deepEqual([tight.start, tight.end], [open.start, open.end]);
  assert.ok(midpointBow(tight) > 0 && midpointBow(tight) < 9);

  const [touching] = connectionRoutes([root, page, { ...obstacle, y: open.start.y }]);
  assert.equal(midpointBow(touching), 0);
  const [short] = connectionRoutes([root, { ...page, x: root.x + root.w + 5 }]);
  assert.ok(midpointBow(short) < 1);
});

test('a dragged child appears on the far side of its drop in each direction', () => {
  const size = { w: 300, h: 200 };
  assert.deepEqual(childAt({x: -50, y: 200}, root, size), {x: -350, y: 100, ...size});
  assert.deepEqual(childAt({x: 650, y: 200}, root, size), {x: 650, y: 100, ...size});
  assert.deepEqual(childAt({x: 200, y: -50}, root, size), {x: 50, y: -250, ...size});
  assert.deepEqual(childAt({x: 200, y: 650}, root, size), {x: 50, y: 650, ...size});
  assert.deepEqual(childAt({x: -75, y: -100}, null, size), {x: -225, y: -200, ...size});
});

test('successive auto-placed children fan around their own parent', () => {
  const size = { w: 440, h: 300 };
  const frames = [root];
  for (let i = 0; i < 4; i++) frames.push(placeChildNear(root, size, frames));
  const [, right, bottom, left, top] = frames;
  assert.ok(right.x > root.x + root.w && right.y + size.h / 2 < root.y + root.h / 2);
  assert.ok(bottom.y > root.y + root.h && bottom.x < right.x);
  assert.ok(left.x + size.w < root.x);
  assert.ok(top.y + size.h < root.y);

  const shifted = frames.map(p => ({ ...p, x: p.x - 2400, y: p.y - 1400 }));
  assert.deepEqual(placeChildNear(shifted[0], size, shifted.slice(0, 3)), shifted[3]);
});

test('auto-placement clears dense and oversized sheets deterministically without moving any', () => {
  const parent = Object.freeze({ x: -320.5, y: -710.1, w: 5500, h: 3300 });
  const size = { w: 535, h: 420 };
  const frames = [parent];
  for (let i = 0; i < 24; i++) {
    const original = structuredClone(frames);
    const next = placeChildNear(parent, size, frames);
    assert.deepEqual(next, placeChildNear(parent, size, [...frames].reverse()));
    assert.deepEqual(frames, original);
    for (const p of frames) {
      assert.ok(Math.max(next.x - p.x - p.w, p.x - next.x - next.w,
        next.y - p.y - p.h, p.y - next.y - next.h) >= 52);
    }
    frames.push(Object.freeze(next));
  }
});
