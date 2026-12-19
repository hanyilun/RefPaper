import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createLocalServer } from '../server.mjs';
import { BoardStore } from '../store.mjs';

const script = fileURLToPath(new URL('../moodboard.mjs', import.meta.url));
const run = promisify(execFile);
const pixel = {
  name: '像素.png', width: 1, height: 1,
  dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+A9sAAAAASUVORK5CYII=',
};

async function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-archives-test-'));
  const root = path.join(temp, '画板目录');
  let server;
  let base;
  async function start() {
    if (server?.listening) await server.stop();
    server = createLocalServer(root);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
  }
  t.after(async () => {
    if (server?.listening) await server.stop();
    if (path.dirname(temp) === os.tmpdir() && path.basename(temp).startsWith('mdb-archives-test-')) {
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  function request(route, data) {
    const options = data === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) };
    return fetch(base + route, { ...options, redirect: 'manual' });
  }
  async function json(route, data) {
    const response = await request(route, data);
    const result = await response.json();
    assert.ok(response.ok, JSON.stringify(result));
    return result;
  }
  async function cliWithLanguage(lang, ...args) {
    const env = { ...process.env, MOODBOARD_LANG: lang, MDB_PORT: String(server.address().port), MDB_DATA_DIR: root };
    const { stdout } = await run(process.execPath, [script, ...args], { env, windowsHide: true });
    return JSON.parse(stdout);
  }
  return { root, temp, start, json, request, cli: (...args) => cliWithLanguage('zh', ...args), cliWithLanguage };
}

function addSelectedCard(store) {
  const asset = store.importAsset(pixel);
  store.operate({ type: 'card.add', id: 'office', poolId: 'root', assetId: asset.id, x: 24, y: 36, w: 140, h: 140 });
  store.operate({ type: 'select', kind: 'card', id: 'office' });
  return asset;
}

test('旧存档可以直接切换，新画板保存独立的布局与原图，重启恢复上次打开的画板', async t => {
  const app = await fixture(t);
  const legacy = new BoardStore(app.root);
  legacy.operate({ type: 'settings.patch', patch: { name: '第一块画板' } });
  const original = addSelectedCard(legacy);
  const before = fs.readFileSync(legacy.file);
  await app.start();
  const initial = await app.json('/api/boards');
  assert.equal(initial.activeId, 'default');
  assert.equal(initial.boards.find(b => b.id === initial.activeId).name, '第一块画板');

  const created = await app.json('/api/boards', { name: '第二块画板' });
  assert.notEqual(created.id, initial.activeId);
  assert.deepEqual(fs.readFileSync(legacy.file), before);
  const scope = '/b/' + created.id;
  const blank = await app.json(scope + '/api/board');
  assert.equal(blank.settings.name, '第二块画板');
  assert.equal(blank.pools.length, 1);
  assert.equal(blank.cards.length, 0);
  assert.equal(blank.assets.length, 0);
  assert.equal((await app.request(scope + original.url)).status, 404);
  const scopedLegacy = await app.json('/b/default/api/board');
  const preview = await app.request(scopedLegacy.assets[0].url);
  assert.deepEqual(Buffer.from(await preview.arrayBuffer()), fs.readFileSync(original.originalPath));
  const imported = await app.json(scope + '/api/assets', { ...pixel, name: '同一张图的另一次收藏.png' });
  assert.equal(imported.id, original.id);
  assert.notEqual(imported.originalPath, original.originalPath);
  assert.equal(imported.url, scope + original.url);
  assert.deepEqual(Buffer.from(await (await app.request(imported.url)).arrayBuffer()), fs.readFileSync(original.originalPath));

  // Both boards contain a group with id "root". An old tab can still write while the new one is open.
  await Promise.all([
    app.json('/b/default/api/op', { type: 'pool.patch', id: 'root', patch: { title: '旧窗口的改动' } }),
    app.json(scope + '/api/op', { type: 'pool.patch', id: 'root', patch: { title: '新窗口的改动' } }),
  ]);
  assert.equal((await app.json('/api/board')).pools[0].title, '旧窗口的改动');
  assert.equal((await app.cli('board')).pools[0].title, '新窗口的改动');
  await app.start();
  const redirect = await app.request('/');
  assert.ok([301, 302, 303, 307, 308].includes(redirect.status));
  assert.equal(new URL(redirect.headers.get('location'), 'http://localhost').pathname, scope + '/');
  assert.equal((await app.json('/api/boards')).activeId, created.id);
  assert.equal((await app.cli('board')).pools[0].title, '新窗口的改动');
  assert.equal((await app.json(scope + '/api/board')).assets[0].url, imported.url);

  await app.json('/api/boards/open', { id: 'default' });
  assert.equal((await app.cli('selected')).originalPath, original.originalPath);
  assert.equal((await app.json('/api/boards')).boards.length, 2);
});

test('从移动后的 board.json 打开存档后，Codex 选中项、写回和原图都来自同一个目录', async t => {
  const app = await fixture(t);
  const beforeMove = path.join(app.temp, '原先的位置');
  const external = path.join(app.temp, '归档 02');
  const store = new BoardStore(beforeMove);
  store.operate({ type: 'settings.patch', patch: { name: '外部归档' } });
  const original = addSelectedCard(store);
  fs.renameSync(beforeMove, external);
  await app.start();
  const record = await app.json('/api/boards/open', { path: path.join(external, 'board.json') });
  assert.equal(record.name, '外部归档');
  assert.equal((await app.json('/api/boards/open', { path: external })).id, record.id);
  const selection = await app.cli('selected');
  assert.equal(selection.id, 'office');
  assert.equal(selection.originalPath, path.join(external, 'assets', path.basename(original.url)));
  const image = await app.request(selection.asset.url);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), fs.readFileSync(selection.originalPath));
  const updated = await app.cli('note', 'selected', '--adopted', '玻璃和草地的交界');
  assert.equal(updated.card.notes[0].adopted, true);
  assert.equal((await app.json('/b/' + record.id + '/api/board')).cards[0].notes[0].text, '玻璃和草地的交界');
  assert.equal((await app.json('/api/board')).cards.length, 0);

  const missing = path.join(app.temp, '不存在的存档');
  assert.equal((await app.request('/api/boards/open', { path: missing })).ok, false);
  assert.equal(fs.existsSync(missing), false);
  const list = await app.json('/api/boards');
  assert.equal(list.activeId, record.id);
  assert.equal(list.boards.length, 2);
});

test('board redirects retain only a supported display language', async t => {
  const app = await fixture(t);
  await app.start();
  for (const [route, suffix] of [
    ['/?lang=en&other=ignore', '?lang=en'],
    ['/index.html?lang=zh', '?lang=zh'],
    ['/?lang=unknown', ''],
  ]) {
    const response = await app.request(route);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/b/default/' + suffix);
  }
});

test('CLI languages share a single stored choice and leave the author’s words as written', async t => {
  const app = await fixture(t);
  addSelectedCard(new BoardStore(app.root));
  await app.start();
  const guide = await app.cliWithLanguage('en', 'labels', 'visual hierarchy', '--context', 'Digital product');
  assert.equal(guide.key, '视觉层级');
  assert.equal(guide.name, 'Visual hierarchy');
  assert.equal(guide.context, 'Digital product');
  assert.ok(guide.question && guide.contextInstruction && guide.contextHint);
  assert.doesNotMatch([guide.question, guide.contextInstruction, guide.contextHint].join(' '), /\p{Script=Han}/u);

  await app.cliWithLanguage('en', 'decision', 'selected', 'take', guide.name, '先看字 First read');
  const board = await app.cli('board');
  assert.deepEqual(board.cards[0].decisions, [{ aspect: guide.key, mode: 'take', detail: '先看字 First read' }]);
  await app.cli('decision', 'selected', 'avoid', guide.key);
  const updated = await app.cliWithLanguage('en', 'board');
  assert.equal(updated.cards[0].decisions.length, 1);
  assert.equal(updated.cards[0].decisions[0].mode, 'avoid');
});
