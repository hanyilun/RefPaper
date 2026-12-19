import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { normalizeBoard, imageFormat } from '../public/board-model.js';
import { sourceFiles } from '../public/reference-files.js';
import { creativeBriefHtml } from '../public/creative-brief.js';
import { saveOnExit } from '../public/runtime.js';

const folder = new URL('../public/night-shift/', import.meta.url);

test('the editable example and its brief use the same complete set of bundled originals', () => {
  const board = normalizeBoard(JSON.parse(readFileSync(new URL('example.json', folder), 'utf8')));
  assert.equal(board.pools.length, 3);
  assert.equal(board.pools.filter(p => p.parentId === 'root').length, 2);
  assert.equal(board.assets.length, 6);
  assert.equal(board.cards.length, 6);
  assert.ok(board.pools.every(p => board.cards.some(c => c.poolId === p.id)));
  const images = new Map();
  for (const asset of board.assets) {
    assert.equal(asset.originalPath, undefined);
    assert.equal(asset.source, '');
    assert.match(asset.name, /^[a-z]+$/i);
    const data = readFileSync(new URL(asset.name.toLowerCase() + '.jpg', folder));
    assert.equal(createHash('sha256').update(data).digest('hex'), asset.id);
    assert.equal(imageFormat(data), 'jpg');
    assert.equal(asset.url, '/assets/' + asset.id + '.jpg');
    images.set(asset.id, 'data:image/jpeg;base64,' + data.toString('base64'));
  }
  const html = creativeBriefHtml(board, undefined, images);
  assert.equal(html.match(/data:image\/jpeg;base64,/g).length, 6);
  assert.ok(html.includes(board.annotations[0].text));
  assert.doesNotMatch(html, /<script\b|file:\/\/|https?:\/\//i);
});

test('blob URLs retain extensions for export, and browser drafts stay with the local store', () => {
  const board = { cards: [{ assetId: 'a' }], assets: [{ id: 'a', name: 'Poster', format: 'jpg', url: 'blob:opaque' }] };
  assert.match(sourceFiles(board).get('a').name, /Poster\.jpg$/);
  const patch = { type: 'settings.patch', patch: { name: 'Paper' } };
  const saved = [];
  saveOnExit(patch, { onExit: op => saved.push(op) });
  assert.deepEqual(saved, [patch]);
});
