import assert from 'node:assert/strict';
import test from 'node:test';
import { archiveOrigin, cameraFrame, frameCamera, MIN_ZOOM, visibleArchiveView } from '../public/canvas-camera.mjs';

const workspace = { x: 312, y: 60, width: 908, height: 680 };
const area = cameraFrame(1510, 860, workspace);
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} ≠ ${expected}`);

test('a saved view outside a narrower window can be temporarily reframed without replacing the saved view', () => {
  const saved = Object.freeze({x:-940,y:1070,zoom:.9});
  const group = {x:1746,y:-1400,w:2411,h:1524};
  const far = {x:-3200,y:0,w:30,h:45};
  assert.equal(visibleArchiveView(saved,192,658,880,[group,far]),null);
  assert.deepEqual(visibleArchiveView(saved,322,2560,1280,[far,group]),{x:-618,y:1070,zoom:.9});
  assert.deepEqual(visibleArchiveView(saved,192,658,880,[{...group,x:1500}]),{x:-748,y:1070,zoom:.9});
  assert.equal(visibleArchiveView(saved,322,2560,1280,[{...group,y:270}]),null);
});

test('automatic framing uses the open part of the desk, even for negative board coordinates', () => {
  assert.deepEqual(area, {
    left: 312, top: 60, right: 1220, bottom: 740, width: 908, height: 680, cx: 766, cy: 400,
  });
  const boxes = [
    { x: -840, y: -90, w: 1600, h: 440 },
    { x: 0, y: -1600, w: 300, h: 1200 },
    { x: 40, y: 125, w: 220, h: 218 },
  ];
  for (const box of boxes) {
    const { x, y, zoom } = frameCamera(area, box);
    near(x + (box.x + box.w / 2) * zoom, area.cx);
    near(y + (box.y + box.h / 2) * zoom, area.cy);
    near(zoom, Math.min(844 / box.w, 608 / box.h, 1.35));
  }
});

test('a missing or unmeasured workspace falls back to the whole canvas', () => {
  const full = { left: 0, top: 0, right: 830, bottom: 560, width: 830, height: 560, cx: 415, cy: 280 };
  assert.deepEqual(cameraFrame(830, 560), full);
  assert.deepEqual(cameraFrame(830, 560, { ...workspace, width: 0 }), full);
  const box = { x: 0, y: 0, w: 120, h: 90 };
  assert.equal(frameCamera(full, box, { maxZoom: 1 }).zoom, 1);
  assert.equal(frameCamera(cameraFrame(28, 30), box).zoom, MIN_ZOOM);
});

test('archive coordinates retain the old sidebar offset independent of the floating sheets', () => {
  const widths = [360, 500, 690, 710, 820, 1050, 1500, 1920];
  assert.deepEqual(widths.map(archiveOrigin), [133, 170, 192, 190, 205, 250, 300, 322]);
});
