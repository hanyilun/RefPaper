import test from 'node:test';
import assert from 'node:assert/strict';

// Load the model as the English web app would. Node isolates each test file.
process.env.MOODBOARD_LANG = 'en';
globalThis.document = {};
const {
  InputError, addAssetMetadata, applyOperation, blankBoard, createAssetMetadata,
  imageFormat, imageType, normalizeBoard,
} = await import('../public/board-model.js');
const browser = await import('../public/pool-layout.mjs');
delete globalThis.document;
const server = await import('../public/pool-layout.mjs?server');

test('the browser model identifies ordinary byte arrays and rejects unrecognized bytes', () => {
  const signatures = {
    png: '\x89PNG\r\n\x1a\n', jpg: '\xff\xd8\xff', gif: 'GIF89a',
    webp: 'RIFF....WEBP', avif: '....ftypavif', ico: '\0\0\x01\0', bmp: 'BM',
    svg: '<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"></svg>',
  };
  for (const [expected, signature] of Object.entries(signatures)) {
    const bytes = Uint8Array.from(signature, c => c.charCodeAt(0));
    assert.equal(imageFormat(bytes), expected);
    assert.match(imageType(expected), /^image\//);
  }
  assert.throws(() => imageFormat(new TextEncoder().encode('<html></html>')), { status: 415 });
});

test('operations mutate a single draft, without depending on disk paths or incrementing a storage revision', () => {
  const board = blankBoard('Prints');
  const hash = 'a'.repeat(64);
  const payload = { width: 180, height: 240, name: 'Pin', source: 'https://i.pinimg.com/poster.jpg' };
  const reference = addAssetMetadata(board, createAssetMetadata(payload, hash, 'jpg'));
  assert.equal(reference.url, '/assets/' + hash + '.jpg');
  assert.equal(reference.originalPath, undefined);
  assert.equal(reference.name, 'Pinterest 参考 01');
  applyOperation(board, { type: 'pool.add', id: 'type', parentId: 'root', x: 640, y: 45 });
  for (const poolId of ['root', 'type']) {
    applyOperation(board, { type: 'cards.add', poolId, items: [{ id: poolId + '-card', assetId: hash, w: 180, h: 240 }] });
  }
  applyOperation(board, { type: 'note.add', id: 'type-card', text: 'Keep the rhythm' });
  applyOperation(board, { type: 'annotation.add', cardIds: ['root-card', 'type-card'], text: 'Shared palette' });
  applyOperation(board, { type: 'asset.remove', id: hash });
  assert.equal(reference.inLibrary, false);
  const again = addAssetMetadata(board, createAssetMetadata({ ...payload, name: 'Other title' }, hash, 'jpg'));
  assert.equal(again, reference);
  assert.equal(again.inLibrary, undefined);
  assert.equal(again.name, 'Pinterest 参考 01');
  assert.equal(board.assets.length, 1);
  assert.equal(board.annotations[0].poolId, 'root');
  assert.ok(board.annotations[0].id);
  assert.equal(board.cards[0].notes.length, 0);
  assert.ok(board.cards[1].notes[0].id);
  assert.equal(board.revision, 0);
  assert.deepEqual(normalizeBoard(structuredClone(board)), board);
  assert.throws(() => createAssetMetadata({ ...payload, height: 0 }, hash, 'jpg'), InputError);
  assert.throws(() => createAssetMetadata(payload, '../bad', 'jpg'), InputError);
  assert.throws(() => createAssetMetadata(payload, hash, 'html'), InputError);
});

test('switching language can expand the displayed sheet without changing saved layout or import positions', () => {
  const board = blankBoard();
  const asset = createAssetMetadata({ name: 'Test', width: 200, height: 200 }, 'a'.repeat(64), 'png');
  addAssetMetadata(board, asset);
  applyOperation(board, { type: 'pool.add', id: 'child', parentId: 'root', x: 0, y: 600, w: 260, h: 150 });
  const add = id => applyOperation(board, { type: 'cards.add', poolId: 'child',
    items: [{ id, assetId: asset.id, w: 200, h: 200 }] });
  add('first');
  for (const aspect of ['视觉层级', '空间逻辑', '角色']) {
    applyOperation(board, { type: 'decision.cycle', id: 'first', aspect });
  }
  const [first] = board.cards;
  assert.ok(browser.cardFooterHeight(first) > server.cardFooterHeight(first));
  add('second');
  const [, second] = board.cards;
  assert.equal(second.y, first.y + first.h + server.cardFooterHeight(first) + server.POOL_PADDING);
  const saved = structuredClone(board);
  assert.deepEqual(saved.pools[1], server.fitPool(saved.pools[1], saved.cards).pool);
  const rendered = browser.layoutForDisplay(board);
  assert.ok(rendered.pools[1].h > saved.pools[1].h);
  assert.deepEqual(rendered.cards, saved.cards);
  assert.deepEqual(board, saved);
});
