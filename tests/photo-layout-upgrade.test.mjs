import assert from 'node:assert/strict';
import test from 'node:test';
import { initialPhotoSize, resizePhotoFromCorner } from '../public/photo-size.mjs';
import { cardFooterHeight, cardFrameLeft, cardFrameWidth, fitPool } from '../public/pool-layout.mjs';
import { upgradeDefaultPhotos } from '../public/photo-layout-upgrade.mjs';

const portrait = { id: 'source', width: 1000, height: 1500 };
const landscape = { id: 'wide', width: 3000, height: 1500 };
const card = (id, patch = {}) => ({
  id, assetId: 'source', poolId: 'A', x: 100, y: 30, w: 100, h: 150,
  z: 1, decisions: [{ aspect: '光线', mode: 'take' }], notes: [], ...patch,
});

test('initial sizes keep the original aspect, cap both axes, and leave small originals at native size', () => {
  assert.deepEqual(initialPhotoSize(portrait), { w: 233, h: 350 });
  assert.deepEqual(initialPhotoSize(landscape), { w: 340, h: 170 });
  assert.deepEqual(initialPhotoSize({ width: 24, height: 32 }), { w: 24, h: 32 });
});

test('corner resizing stays continuous when pointer axes pull in opposite directions', () => {
  const photo = { w: 240, h: 320 };
  assert.deepEqual(resizePhotoFromCorner(photo, 60, 0), { w: 300, h: 400 });
  assert.deepEqual(resizePhotoFromCorner(photo, 0, 80), { w: 300, h: 400 });
  assert.deepEqual(resizePhotoFromCorner(photo, 60, 80), { w: 300, h: 400 });
  assert.deepEqual(resizePhotoFromCorner(photo, -60, -80), { w: 180, h: 240 });
  assert.deepEqual([-79, -80, -81].map(dy => resizePhotoFromCorner(photo, 60, dy).w),
    [240.75, 240, 239.25]);
  const tiny = resizePhotoFromCorner(photo, -9999, -9999);
  assert.equal(tiny.w, 32);
  assert.equal(tiny.w / tiny.h, photo.w / photo.h);
});

test('a resized photo keeps its world-space top left when its caption becomes wider than the image', () => {
  let layout = fitPool({ id: 'A', x: -300, y: 45, w: 250, h: 200 },
    [card('resized', { x: 16, y: 16, w: 240, h: 320 })]);
  const imageLeft = ({ pool, cards: [c] }) =>
    pool.x + cardFrameLeft(c) + (cardFrameWidth(c) - c.w) / 2;
  const left = imageLeft(layout), top = layout.pool.y + layout.cards[0].y;
  for (const width of [221, 220, 219, 80, 32, 245]) {
    const c = layout.cards[0];
    layout = fitPool(layout.pool, [{ ...c, ...resizePhotoFromCorner(c, width - c.w, 0) }]);
    assert.equal(imageLeft(layout), left);
    assert.equal(layout.pool.y + layout.cards[0].y, top);
  }
});

test('old default-sized photos grow around their horizontal center once per board', () => {
  const first = card('portrait');
  const handSized = card('manual', { poolId: 'B', w: 80, h: 120 });
  const handBefore = structuredClone(handSized);
  const wide = card('panorama', { poolId: 'C', assetId: 'wide', w: 215, h: 108 });
  const board = { assets: [portrait, landscape], cards: [first, handSized, wide] };
  upgradeDefaultPhotos(board);
  assert.equal(first.w, 233);
  assert.equal(first.h, 350);
  assert.equal(first.x + first.w / 2, 150);
  assert.equal(first.y, 30);
  assert.equal(wide.w, 340);
  assert.deepEqual(first.decisions, [{ aspect: '光线', mode: 'take' }]);
  assert.deepEqual(handSized, handBefore);
  // A user may subsequently resize a card back to exactly the old thumbnail size.
  Object.assign(first, { w: 100, h: 150 });
  const reopened = structuredClone(board);
  upgradeDefaultPhotos(reopened);
  assert.deepEqual(reopened, board);
});

test('enlargement respects neighboring photographs and the entire annotation area', () => {
  const photo = card('photo');
  const originalBottom = photo.y + photo.h + cardFooterHeight(photo);
  const neighbor = card('neighbor', { y: originalBottom + 68, w: 90, h: 135 });
  const right = card('right', { x: 329, y: 10, w: 95, h: 140 });
  const originalGap = cardFrameLeft(right) - (cardFrameLeft(photo) + cardFrameWidth(photo));
  const board = { assets: [portrait], cards: [photo, neighbor, right] };
  upgradeDefaultPhotos(board);
  assert.ok(photo.h > 150 && photo.h < 350);
  assert.ok(photo.y + photo.h + cardFooterHeight(photo) <= neighbor.y - 12);
  const gap = cardFrameLeft(right) - (cardFrameLeft(photo) + cardFrameWidth(photo));
  assert.ok(gap >= Math.min(12, originalGap));
  assert.equal(neighbor.y, originalBottom + 68);
});
