import './locale-zh.mjs';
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
import { allAspects, aspectGuide, aspectLabel } from '../public/lenses.js';
import { categories, contextPresets, contextHint } from '../public/vocabulary.js';
import { cardFooterHeight, cardFrameLeft, cardFrameWidth, poolFooterHeight, POOL_HEADER, POOL_PADDING } from '../public/pool-layout.mjs';

const picture = {
  name: 'pixel.png', width: 1, height: 1,
  dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+A9sAAAAASUVORK5CYII=',
};

function fixture(t) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'mdb-api-test-'));
  t.after(() => {
    if (path.dirname(folder) === os.tmpdir() && path.basename(folder).startsWith('mdb-api-test-')) {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  return folder;
}

async function start(folder) {
  const server = createLocalServer(folder);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;
  const send = (route, data, headers) => fetch(url + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data),
  });
  async function post(route, data) {
    const response = await send(route, data);
    const result = await response.json();
    assert.ok(response.ok, JSON.stringify(result));
    return result;
  }
  return { server, url, send, post, op: data => post('/api/op', data) };
}

test('原图共用、独立卡片、并发写回、实时通知和重新打开', async t => {
  const root = fixture(t);
  let app = await start(root);
  try {
    const asset = await app.post('/api/assets', picture);
    assert.equal((await app.post('/api/assets', { ...picture, name: 'same image.png' })).id, asset.id);
    assert.equal((await fetch(app.url + asset.url)).headers.get('content-type'), 'image/png');
    assert.ok(fs.existsSync(asset.originalPath));
    await app.op({ type: 'pool.add', id: 'child', parentId: 'root', title: '视觉张力', x: 540, y: 20 });
    for (const [id, poolId] of [['a', 'root'], ['b', 'child']]) {
      await app.op({ type: 'card.add', id, poolId, assetId: asset.id, x: 10, y: 20, w: 130, h: 130 });
    }
    await app.op({ type: 'select', kind: 'card', id: 'b' });
    const previous = await (await fetch(app.url + '/api/board')).json();
    const previousLeft = previous.pools.find(p => p.id === 'child').x;
    const feed = new AbortController();
    const events = await fetch(app.url + '/api/events', { signal: feed.signal });
    const reader = events.body.getReader();
    const initial = new TextDecoder().decode((await reader.read()).value);
    assert.match(initial, /event: revision/);
    await Promise.all([
      app.op({ type: 'card.patch', id: 'b', patch: { x: -13, y: 19, w: 200, h: 200, z: 3 } }),
      app.op({ type: 'note.add', id: 'b', text: '他们还在正常开会。', adopted: true }),
      app.op({ type: 'tag.add', kind: 'card', id: 'b', tag: '视觉张力' }),
      app.op({ type: 'viewport.set', x: 42, y: -24, zoom: 1.8 }),
    ]);
    assert.match(new TextDecoder().decode((await reader.read()).value), /event: revision/);
    feed.abort();
    const before = await (await fetch(app.url + '/api/board')).json();
    assert.deepEqual(before.selection, { kind: 'card', id: 'b' });
    assert.equal(before.assets.length, 1);
    assert.equal(before.cards[0].notes.length, 0);
    assert.equal(before.cards[1].notes[0].text, '他们还在正常开会。');
    assert.equal(before.cards[1].notes[0].adopted, true);
    // Local coordinates are rebased when the image expands the left edge.
    assert.equal(before.pools.find(p => p.id === 'child').x + before.cards[1].x, previousLeft - 13);
    assert.equal(before.cards[1].w, 200);
    await app.server.stop();
    app = await start(root);
    assert.deepEqual(await (await fetch(app.url + '/api/board')).json(), before);
    const afterDelete = await app.op({ type: 'card.remove', id: 'b' });
    assert.equal(afterDelete.assets.length, 1);
    assert.equal(afterDelete.selection, null);
  } finally { if (app.server.listening) await app.server.stop(); }
});

test('拒绝无效更新且不产生半次写入；网页和来源边界明确', async t => {
  const root = fixture(t);
  const app = await start(root);
  try {
    const response = await app.send('/api/op', { type: 'pool.patch', id: 'root', patch: { x: 98, w: 0 } });
    assert.equal(response.status, 400);
    const blocked = await app.send('/api/op', { type: 'settings.patch', patch: { name: 'bad' } },
      { Origin: 'https://example.com' });
    assert.equal(blocked.status, 403);
    const board = await (await fetch(app.url + '/api/board')).json();
    assert.equal(board.pools[0].x, 0);
    assert.equal(board.revision, 0);
    assert.equal((await app.send('/api/fetch-image', { url: app.url + '/' })).status, 400);
    assert.equal((await app.send('/api/assets', { ...picture, dataUrl: 'data:image/png;base64,YWJj' })).status, 415);
  } finally { await app.server.stop(); }
});

test('Pinterest 无标题的图片按画板编号，去重、移除、重开和本地同名文件都不会打乱已有编号', t => {
  const root = fixture(t);
  let store = new BoardStore(root);
  const make = (color, name, source = 'https://pin.it/Ab123') => ({
    name, source, width:1, height:1,
    dataUrl:'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><rect fill="' + color + '"/></svg>').toString('base64'),
  });
  const reserved = store.importAsset(make('red', 'Pinterest 参考 09', ''));
  const unnamed = make('blue', '其中包括图片：');
  const first = store.importAsset(unnamed);
  assert.equal(first.name, 'Pinterest 参考 10');
  assert.equal(store.importAsset(unnamed).id, first.id);
  assert.equal(store.board.pinterestNameSequence, 10);
  const titled = store.importAsset(make('green', '夜里的花店', 'https://fr.pinterest.com/pin/12345/'));
  assert.equal(titled.name, '夜里的花店');
  assert.equal(store.board.pinterestNameSequence, 10);
  store.operate({type:'asset.remove', id:first.id});
  store = new BoardStore(root);
  assert.equal(store.importAsset(make('yellow', undefined)).name, 'Pinterest 参考 11');
  assert.equal(store.board.assets.find(asset => asset.id === reserved.id).name, 'Pinterest 参考 09');
  assert.equal(new BoardStore(fixture(t)).importAsset(unnamed).name, 'Pinterest 参考 01');
});

test('打开旧画板只修复 Pinterest 名字一次，并保留卡片、原图与原来的存档备份', t => {
  const root = fixture(t);
  let store = new BoardStore(root);
  const cdn = 'https://i.pinimg.com/originals/ab/cd/ef/file.jpg';
  const sources = [cdn, 'https://fr.pinterest.com/pin/12345/', '', 'https://example.org/poster', cdn];
  const oldNames = ['其中包括图片：', '其中包括图片：', '其中包括图片：', '其中包括图片：', '海岸构成研究'];
  const ids = sources.map((source,i) => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (i+1) + '" height="1"></svg>';
    return store.importAsset({name:'先前的名字', width:i+1, height:1, source,
      dataUrl:'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')}).id;
  });
  store.operate({type:'card.add', id:'card', poolId:'root', assetId:ids[1], x:7, y:9, w:50, h:25});
  const saved = JSON.parse(fs.readFileSync(store.file,'utf8'));
  saved.assets.forEach((asset,i) => { asset.name = oldNames[i]; });
  fs.writeFileSync(store.file,JSON.stringify(saved),'utf8');
  store = new BoardStore(root);
  const expected = ['Pinterest 参考 01','Pinterest 参考 02', ...oldNames.slice(2)];
  assert.deepEqual(store.board.assets.map(asset => asset.name), expected);
  assert.deepEqual(store.board.assets.map(asset => asset.id), ids);
  assert.deepEqual(store.board.cards, saved.cards);
  assert.deepEqual(JSON.parse(fs.readFileSync(store.file + '.bak','utf8')).assets.map(asset => asset.name), oldNames);
  assert.deepEqual(JSON.parse(fs.readFileSync(store.file,'utf8')).assets.map(asset => asset.name), expected);
  assert.equal(store.board.revision, saved.revision + 1);
  assert.equal(new BoardStore(root).board.revision, store.board.revision);
});

test('批量拖入按完整卡片排版，首张照片在组扩张前后的落点一致', t => {
  const store = new BoardStore(fixture(t));
  const asset = store.importAsset(picture);
  const card = (id, w, h) => ({id, assetId: asset.id, w, h});
  store.operate({type: 'card.add', ...card('old', 80, 180), poolId: 'root', x: -60, y: -30});
  const { base } = store.board.pools[0];
  const drop = {x: -60, y: -30};
  const rev = store.board.revision;
  const board = store.operate({
    type: 'cards.add', poolId: 'root', drop, selectLast: true,
    items: [card('portrait', 108, 340), card('wide', 350, 200), card('next-row', 90, 200)],
  });
  const [old, first, second, third] = board.cards;
  const pool = board.pools[0];
  assert.deepEqual([pool.x + first.x, pool.y + first.y], [base.x + drop.x, base.y + drop.y]);
  assert.deepEqual([first.x, first.y], [old.x, old.y]); // The overlap was intentional.
  assert.equal(cardFrameLeft(second) - cardFrameLeft(first) - cardFrameWidth(first), POOL_PADDING);
  assert.equal(cardFrameLeft(third), cardFrameLeft(first));
  const afterFirstChoice = card => card.h + cardFooterHeight({ ...card, decisions: [{ aspect: '光线', mode: 'take' }] });
  assert.equal(third.y, first.y + Math.max(afterFirstChoice(first), afterFirstChoice(second)) + POOL_PADDING);
  assert.equal(board.revision, rev + 1);
  assert.deepEqual(board.selection, {kind: 'card', id: third.id});
});

test('自动加入避开原有照片和备注，连续批次各有位置，失败的批次完整回滚', t => {
  const store = new BoardStore(fixture(t));
  const asset = store.importAsset(picture);
  const add = (...ids) => store.operate({type: 'cards.add', poolId: 'root',
    items: ids.map(id => ({id, assetId: asset.id, w: 300, h: 250}))});
  add('existing');
  store.operate({type: 'note.add', id: 'existing', text: '一条较长的备注。'.repeat(12)});
  add('batch-a', 'batch-b');
  add('single');
  const frames = store.board.cards.map(c => ({
    x: cardFrameLeft(c), y: c.y, w: cardFrameWidth(c), h: c.h + cardFooterHeight(c),
  }));
  frames.forEach((a, i) => {
    for (const b of frames.slice(i + 1)) {
      assert.ok(a.x + a.w + POOL_PADDING <= b.x || b.x + b.w + POOL_PADDING <= a.x ||
        a.y + a.h + POOL_PADDING <= b.y || b.y + b.h + POOL_PADDING <= a.y);
    }
  });
  const before = store.board;
  assert.throws(() => add('new', 'existing'), /ID 已被使用/);
  assert.equal(store.board, before);
});

test('中断后的数据文件使用最近一次有效备份恢复', t => {
  const root = fixture(t);
  const original = new BoardStore(root);
  original.operate({ type: 'settings.patch', patch: { name: '第一轮' } });
  original.operate({ type: 'settings.patch', patch: { name: '第二轮' } });
  fs.writeFileSync(original.file, 'partial data');
  const recovered = new BoardStore(root);
  assert.equal(recovered.board.settings.name, '第一轮');
  assert.equal(JSON.parse(fs.readFileSync(recovered.file, 'utf8')).settings.name, '第一轮');
  assert.ok(fs.readdirSync(root).some(name => name.startsWith('board.json.damaged-')));
});

test('移除收藏保留板上的原图与卡片，重复导入恢复收藏，最后一处引用随组移除', async t => {
  const dir = fixture(t);
  const app = await start(dir);
  try {
    const asset = await app.post('/api/assets', picture);
    const addCard = (id, poolId) => ({type:'card.add', id, poolId, assetId:asset.id, x:30, y:30, w:100, h:100});
    await app.op({type:'pool.add',id:'other',parentId:null,x:500,y:0});
    await app.op(addCard('a','root'));
    await app.op(addCard('b','other'));
    await app.op({type:'decision.set',id:'a',aspect:'构图',mode:'avoid'});
    const before = await app.op({type:'note.add',id:'b',text:'保留这次引用的备注',adopted:true});
    const hidden = await app.op({type:'asset.remove',id:asset.id});
    assert.deepEqual(hidden.cards,before.cards);
    assert.deepEqual(hidden.assets,[{...asset,inLibrary:false}]);
    assert.deepEqual(new BoardStore(dir).board,hidden);
    assert.deepEqual(Buffer.from(await (await fetch(app.url+asset.url)).arrayBuffer()),fs.readFileSync(asset.originalPath));
    assert.equal((await app.send('/api/op',addCard('stale','root'))).status,409);
    const restored = await app.post('/api/assets',{...picture,name:'另一份同图.png'});
    assert.deepEqual(restored,asset);
    assert.deepEqual(await app.post('/api/assets',picture),asset);
    assert.equal(new BoardStore(dir).board.revision,hidden.revision+1);
    const [, racingAdd] = await Promise.all([
      app.op({type:'asset.remove',id:asset.id}), app.send('/api/op',addCard('racing-add','other')),
    ]);
    const afterRace = await (await fetch(app.url+'/api/board')).json();
    assert.equal(afterRace.assets[0].inLibrary,false);
    assert.equal(afterRace.cards.some(c => c.id === 'racing-add'),racingAdd.ok);
    if (racingAdd.ok) await app.op({type:'card.remove',id:'racing-add'});
    else assert.equal(racingAdd.status,409);
    const remaining = await app.op({type:'card.remove',id:'a'});
    assert.deepEqual(remaining.assets,hidden.assets);
    assert.deepEqual(remaining.cards,[before.cards[1]]);
    const final = await app.op({type:'items.remove',items:[{kind:'pool',id:'other'}]});
    assert.deepEqual(final.cards,[]);
    assert.deepEqual(final.assets,[]);
    assert.ok(fs.existsSync(asset.originalPath));
    await app.op({type:'settings.patch',patch:{name:'推进备份'}});
    assert.equal(fs.existsSync(asset.originalPath),false);
    assert.equal((await fetch(app.url+asset.url)).status,404);
  } finally { await app.server.stop(); }
});

test('未使用的原图从资料库移除，损坏时仍可从备份恢复；被占用的待删文件可重启重试', t => {
  const dir = fixture(t);
  let store = new BoardStore(dir);
  const asset = store.importAsset(picture);
  const remove = () => store.operate({type:'asset.remove',id:asset.id});
  assert.deepEqual(remove().assets,[]);
  store = new BoardStore(dir);
  assert.deepEqual(store.board.assets,[]);
  assert.ok(fs.existsSync(asset.originalPath));
  fs.writeFileSync(store.file,'truncated');
  store = new BoardStore(dir);
  assert.deepEqual(store.board.assets,[asset]);
  assert.ok(fs.existsSync(asset.originalPath));
  remove();

  // Re-import while the previous snapshot still protects the file.
  assert.equal(store.importAsset(picture).id,asset.id);
  store.operate({type:'settings.patch',patch:{name:'仍收藏'}});
  assert.ok(fs.existsSync(asset.originalPath));
  remove();
  const keep = path.join(dir,'assets','a'.repeat(64)+'.png');
  fs.writeFileSync(keep,'outside the deletion request');
  const rm = fs.rmSync;
  const locked = t.mock.method(fs,'rmSync',(file, options) => {
    if (file === asset.originalPath) throw new Error('file is being used');
    return rm(file,options);
  });
  store.operate({type:'settings.patch',patch:{name:'备份已向前'}});
  locked.mock.restore();
  assert.ok(fs.existsSync(asset.originalPath));
  store = new BoardStore(dir);
  assert.equal(store.board.settings.name,'备份已向前');
  assert.equal(fs.existsSync(asset.originalPath),false);
  assert.ok(fs.existsSync(keep));
});

function sceneFixture(t) {
  const dir = fixture(t);
  const store = new BoardStore(dir);
  const asset = store.importAsset(picture);
  const op = (type, fields) => store.operate({type, ...fields});
  function pool(id, parentId, x, y) {
    return op('pool.add', {id, parentId, x, y, w: 250, h: 182});
  }
  function card(id, poolId, x, y) {
    return op('card.add', {id, poolId, assetId: asset.id, x, y, w: 40, h: 40});
  }
  const refs = (...ids) => ids.map(id => ({kind: store.board.pools.some(p => p.id === id) ? 'pool' : 'card', id}));
  return {dir, store, asset, op, pool, card, refs};
}

function position(board, id) {
  const card = board.cards.find(c => c.id === id);
  const pool = board.pools.find(p => p.id === (card ? card.poolId : id));
  return card ? [pool.x + card.x, pool.y + POOL_HEADER + card.y] : [pool.x, pool.y];
}

test('池子可向四边扩张、收回，并保留手动尺寸和同池其他图片的世界位置', t => {
  const {store, op, pool, card} = sceneFixture(t);
  pool('p', 'root', 500, 320);
  card('inside', 'p', 32, 24);
  const original = position(store.board, 'inside');
  const frame = () => store.board.pools.find(p => p.id === 'p');
  const initial = { ...frame() };
  card('edge', 'p', -200, -120);
  let p = store.board.pools.find(p => p.id === 'p');
  const edge = store.board.cards.find(c => c.id === 'edge');
  const overhang = (cardFrameWidth(edge) - edge.w) / 2;
  assert.deepEqual([p.x, p.y], [initial.x - 200 - overhang - POOL_PADDING, initial.y - 120 - POOL_PADDING]);
  assert.deepEqual(position(store.board, 'inside'), original);
  assert.deepEqual(position(store.board, 'edge'), [initial.x - 200, initial.y + POOL_HEADER - 120]);
  const edgeLeft = p.x, edgeTop = p.y;
  op('card.patch', {id:'edge', patch:{x: 900, y: 700, w: 250, h: 250}});
  p = store.board.pools.find(p => p.id === 'p');
  assert.deepEqual([p.x,p.y],[initial.x,initial.y]);
  assert.equal(p.x + p.w, edgeLeft + 900 + 250 + POOL_PADDING);
  const resized = store.board.cards.find(c => c.id === 'edge');
  assert.equal(p.y + p.h, edgeTop + POOL_HEADER + 700 + 250 + cardFooterHeight(resized)
    + POOL_PADDING + poolFooterHeight(p) + 2);
  assert.deepEqual(position(store.board, 'inside'), original);
  const beforeNote = p.h;
  op('note.add', {id:'edge', text:'新增说明应有空间可读。'});
  assert.ok(store.board.pools.find(p => p.id === 'p').h > beforeNote);
  op('card.remove',{id:'edge'});
  p = store.board.pools.find(p => p.id === 'p');
  assert.deepEqual([p.x,p.y,p.w,p.h],[initial.x,initial.y,initial.w,initial.h]);
  op('pool.patch',{id:'p',patch:{w:490,h:230}});
  const manual = { ...frame() };
  card('stretch', 'p', 900, 900);
  op('card.remove',{id:'stretch'});
  p = store.board.pools.find(p => p.id === 'p');
  assert.deepEqual([p.w,p.h],[manual.w,manual.h]);
  assert.deepEqual([p.base.w,p.base.h],[490,230]);
  op('pool.patch',{id:'p',patch:{w:1100,h:800}});
  const beforeFit=position(store.board,'inside');
  op('pool.fit',{id:'p'});
  p = store.board.pools.find(p => p.id === 'p');
  assert.deepEqual([p.base.w,p.base.h],[440,300]);
  assert.deepEqual(position(store.board,'inside'),beforeFit);
  assert.equal(cardFrameLeft(store.board.cards.find(c=>c.id==='inside')), POOL_PADDING);
});

test('混选移动去重、批量打标签和删除保持事务性，未选子池与原图保留', t => {
  const {dir, store, asset, op, pool, card, refs} = sceneFixture(t);
  pool('p','root',500,0);
  pool('q','p',800,300);
  pool('r','q',1100,600);
  card('a','p',20,24); card('b','q',20,24); card('c','r',20,24);
  const originalQ = store.board.pools.find(pool => pool.id === 'q').base;
  const originalR = position(store.board, 'r');
  const items = refs('p','a','b','a');
  op('select.many',{items});
  assert.equal(store.board.selection,null);
  assert.equal(store.board.selectionItems.length,3);
  const moved = op('items.move',{items,dx:50,dy:10});
  assert.deepEqual(position(moved,'a'),[570,POOL_HEADER + 24 + 10]);
  assert.deepEqual(position(moved,'b'),[870,300 + POOL_HEADER + 24 + 10]);
  assert.deepEqual(moved.pools.find(pool => pool.id === 'q').base,originalQ);
  assert.deepEqual(position(moved,'r'),originalR);
  assert.throws(()=>op('items.tag',{items,tag:'尺度'}), /只选择图片/);
  assert.throws(()=>op('items.note',{items,text:'同一要求'}), /只选择图片/);
  assert.deepEqual(store.board,moved);
  const images=refs('a','b','a');
  const annotated=op('items.note',{items:images,text:'同一要求',adopted:true});
  const notes=annotated.cards.slice(0,2).map(c=>c.notes);
  assert.ok(notes.every(set=>set.length===1 && set[0].text==='同一要求' && set[0].adopted));
  assert.notEqual(notes[0][0].id,notes[1][0].id);
  const tagged=op('items.tag',{items:images,tag:'尺度'});
  assert.deepEqual(tagged.cards.find(c=>c.id==='a').tags,['尺度']);
  assert.deepEqual(tagged.cards.find(c=>c.id==='b').tags,['尺度']);
  const before = structuredClone(store.board);
  assert.throws(()=>op('items.remove',{items:[...items,{kind:'card',id:'missing'}]}));
  assert.deepEqual(store.board,before);
  const pruned=op('items.remove',{items:refs('p','q')});
  assert.equal(pruned.pools.find(p=>p.id==='r').parentId,'root');
  assert.deepEqual(position(pruned,'r'),originalR);
  assert.deepEqual(pruned.cards.map(c=>c.id),['c']);
  assert.deepEqual(pruned.selectionItems,[]);
  op('items.remove',{items:refs('root')});
  assert.equal(store.board.pools[0].parentId,null);
  op('items.remove',{items:refs('r')});
  assert.deepEqual(store.board.pools,[]);
  assert.deepEqual(store.board.cards,[]);
  assert.ok(fs.existsSync(asset.originalPath));
  const reloaded = new BoardStore(dir);
  assert.deepEqual(reloaded.board,store.board);
  reloaded.operate({type:'pool.add',id:'fresh',parentId:null,x:-100,y:0});
  assert.equal(reloaded.board.pools[0].id,'fresh');
});

test('旧画板的单选状态和手动尺寸兼容，新板支持独立顶层节点', t => {
  const {dir,store,op} = sceneFixture(t);
  op('pool.patch',{id:'root',patch:{w:790,h:310}});
  const old=structuredClone(store.board);
  delete old.selectionItems;
  old.selection={kind:'pool',id:'root'};
  delete old.pools[0].base;
  fs.writeFileSync(store.file,JSON.stringify(old));
  const reload=new BoardStore(dir);
  assert.deepEqual(reload.board.selectionItems,[old.selection]);
  assert.deepEqual(reload.board.pools[0].base,{x:0,y:0,w:790,h:310});
  reload.operate({type:'pool.add',id:'other',parentId:null,x:200,y:400});
  reload.operate({type:'select.many',items:[old.selection,{kind:'pool',id:'other'}]});
  reload.operate({type:'items.remove',items:[old.selection]});
  assert.deepEqual(reload.board.selection,{kind:'pool',id:'other'});
});

test('同一原图的不同卡片可独立取舍，切换状态保留说明，与并发写入相容', async t => {
  const dir = fixture(t);
  const app = await start(dir);
  try {
    const asset = await app.post('/api/assets', picture);
    for (const id of ['c1', 'c2']) {
      await app.op({type:'card.add', id, assetId: asset.id, poolId:'root', x:20, y:20, w:100, h:100});
    }
    await app.op({type:'tag.add', kind:'card', id:'c1', tag:'光线'});
    const dataFile = path.join(dir, 'board.json');
    const oldBytes = fs.readFileSync(dataFile);
    const old = new BoardStore(dir).board;
    assert.equal(old.cards[0].decisions, undefined);
    assert.deepEqual(fs.readFileSync(dataFile), oldBytes);
    const set = (aspect, mode, detail) => app.op({type:'decision.set', id:'c1', aspect, mode, detail});
    await Promise.all([
      set('构图', 'take', '画面左侧的留白'), set('光线', 'avoid', '不要顶光'),
      app.op({type:'note.add', id:'c1', text:'临时想法'}),
    ]);
    let board = await set(' 构图 ', 'avoid');
    let c = board.cards[0];
    assert.equal(c.decisions.length, 2);
    assert.deepEqual(c.decisions.find(d => d.aspect === '构图'), {aspect:'构图', mode:'avoid', detail:'画面左侧的留白'});
    assert.deepEqual(c.tags, ['光线']);
    assert.equal(c.notes[0].text, '临时想法');
    assert.equal(board.cards[1].decisions, undefined);
    board = await set('构图', 'take', '');
    assert.deepEqual(board.cards[0].decisions.find(d => d.aspect === '构图'), {aspect:'构图', mode:'take'});
    board = await set('构图', 'clear');
    assert.deepEqual(board.cards[0].decisions, [{aspect:'光线', mode:'avoid', detail:'不要顶光'}]);
    for (const fields of [{aspect:' '}, {mode:'other'}, {detail:null}, {id:'root'}]) {
      const res = await app.send('/api/op', {type:'decision.set', id:'c1', mode:'take', aspect:'光线', ...fields});
      assert.ok(res.status >= 400);
    }
    assert.deepEqual(new BoardStore(dir).board,board);
  } finally { await app.server.stop(); }
});

test('图片标签分别循环，旧自定义维度与新维度在清除后仍可使用', async t => {
  const dir = fixture(t);
  const app = await start(dir);
  try {
    const asset = await app.post('/api/assets', picture);
    await app.op({ type:'card.add', id:'c', assetId:asset.id, poolId:'root', x:24, y:24, w:150, h:150 });
    const card = { kind:'card', id:'c', aspect:'节奏' };
    let board = await app.op({ type:'decision.set', ...card, mode:'take', custom:true, detail:'长短交替' });
    assert.deepEqual(board.cards[0].customAspects, ['节奏']);
    board = await app.op({ type:'decision.cycle', ...card });
    assert.deepEqual(board.cards[0].decisions, [{ aspect:'节奏', mode:'avoid', detail:'长短交替' }]);
    board = await app.op({ type:'decision.cycle', ...card });
    assert.deepEqual(board.cards[0].decisions, []);
    await Promise.all([1, 2, 3].map(() => app.op({ type:'decision.cycle', ...card })));
    board = await app.op({ type:'decision.set', ...card, aspect:'尺度', mode:'clear', custom:true });
    assert.deepEqual(board.cards[0].decisions, []);
    assert.deepEqual(board.cards[0].customAspects, ['节奏', '尺度']);
    assert.deepEqual(new BoardStore(dir).board, board);

    await app.server.stop();
    const legacyBoard = structuredClone(board);
    delete legacyBoard.cards[0].customAspects;
    legacyBoard.cards[0].decisions = [{ aspect:'旧维度', mode:'avoid', detail:'旧说明' }];
    fs.writeFileSync(path.join(dir, 'board.json'), JSON.stringify(legacyBoard));
    const reopened = new BoardStore(dir);
    const cleared = reopened.operate({ type:'decision.cycle', kind:'card', id:'c', aspect:'旧维度' });
    assert.deepEqual(cleared.cards[0].customAspects, ['旧维度']);
    assert.deepEqual(cleared.cards[0].decisions, []);
  } finally { if (app.server.listening) await app.server.stop(); }
});

test('新参考组取舍可以循环和保存，和历史字段、组名、卡片取舍分别存储', t => {
  const { dir, store, op, pool, card } = sceneFixture(t);
  pool('style', 'root', 400, 0);
  pool('branch', 'style', 800, 0);
  pool('leaf', 'branch', 1200, 0);
  card('ref', 'leaf', 50, 100);
  op('tag.add',{kind:'card',id:'ref',tag:'光线'});
  op('decision.set',{kind:'card',id:'ref',aspect:'角色',mode:'take'});
  const originalCard = structuredClone(store.board.cards[0]);
  const originalLeaf = structuredClone(store.board.pools.find(p=>p.id==='leaf'));
  const original = structuredClone(store.board);
  const fields = {
    sourceTag:'来源记录', tags:['角色','组内旧线索'], customAspects:['对比','景深','速度','尺度'],
    decisions:['对比','景深','速度','尺度','光线','角色'].map(aspect=>({aspect,mode:'avoid'})),
  };
  Object.assign(original.pools.find(p=>p.id==='style'),fields);
  fs.writeFileSync(store.file,JSON.stringify(original));
  const reload=new BoardStore(dir);
  for(const change of [
    {type:'tag.add',kind:'pool',id:'style',tag:'新线索'},
    {type:'tag.remove',kind:'pool',id:'style',tag:'旧线索'},
  ]) assert.throws(()=>reload.operate(change),/图片/);
  assert.throws(()=>reload.operate({type:'pool.add',id:'new',x:0,y:0,sourceTag:'旧字段'}),/decision.set/);
  const group = {kind:'pool',id:'style',aspect:'光线'};
  const state = () => reload.board.pools.find(p=>p.id==='style').referenceTags;
  assert.equal(state(),undefined);
  reload.operate({type:'decision.cycle',...group});
  assert.deepEqual(state().decisions,[{aspect:'光线',mode:'take'}]);
  reload.operate({type:'decision.set', ...group, mode:'avoid',detail:'避开顶光'});
  reload.operate({type:'decision.cycle', ...group});
  assert.deepEqual(state().decisions,[]);
  reload.operate({type:'decision.set', ...group,aspect:'节奏',mode:'take',detail:'长短交替'});
  reload.operate({type:'decision.cycle', ...group,aspect:'节奏'});
  assert.deepEqual(state(),{customAspects:['节奏'],decisions:[{aspect:'节奏',mode:'avoid',detail:'长短交替'}]});
  const updated=reload.operate({type:'pool.patch',id:'style',patch:{title:'光线'}});
  assert.deepEqual(updated.cards[0],originalCard);
  assert.deepEqual(updated.pools.find(p=>p.id==='leaf'),originalLeaf);
  const archived=new BoardStore(dir).board.pools.find(p=>p.id==='style');
  assert.deepEqual(archived.referenceTags,state());
  for(const [key,value] of Object.entries(fields)) assert.deepEqual(archived[key],value);
});

test('将待讨论线索原子转成已采用备注，重试、同文已有备注和无效线索不会多写', t => {
  const { store, op, card } = sceneFixture(t);
  card('ref', 'root', 16, 16);
  for (const tag of ['冷白光','低地平线']) op('tag.add', { kind:'card', id:'ref', tag });
  op('note.add', { id:'ref', text:'冷白光' });
  const existing = store.board.cards[0].notes[0].id;
  for (const tag of ['冷白光','低地平线','低地平线']) op('note.promoteTag', { id:'ref', tag });
  const result = store.board;
  assert.deepEqual(result.cards[0].tags, []);
  assert.equal(result.cards[0].notes.length, 2);
  assert.equal(result.cards[0].notes[0].id, existing);
  assert.deepEqual(result.cards[0].notes.map(n => [n.text,n.adopted]), [['冷白光',true],['低地平线',true]]);
  assert.throws(()=>op('note.promoteTag',{id:'ref',tag:'不在线索中'}),/找不到/);
  assert.deepEqual(store.board,result);
});

test('CLI 离线列出共用预设，保留 question 字段且只输出一次每项执行指引', async t => {
  const folder = path.join(fixture(t), 'unused-data');
  const script = fileURLToPath(new URL('../moodboard.mjs', import.meta.url));
  const env = { ...process.env, MDB_PORT:'invalid', MDB_DATA_DIR:folder };
  const run = (...args) => promisify(execFile)(process.execPath, [script, 'labels', ...args], {env, windowsHide:true});
  const guides = JSON.parse((await run()).stdout);
  assert.deepEqual(guides.map(g => g.key), allAspects);
  assert.deepEqual(guides.map(g => g.name), allAspects.map(aspectLabel));
  assert.equal(new Set(guides.map(g => g.name)).size, guides.length);
  for (const legacy of ['构图','光线','配色','空间关系','角色设计','特效表现','视觉张力','语境关系','表达态度',
    '空间逻辑','行为逻辑','材料与物性','时间结构','观看方式','媒介语言']) {
    assert.ok(guides.some(g => g.name === legacy), legacy);
  }
  assert.doesNotMatch(JSON.stringify(guides), /https?:\/\//i);
  for (const [index, guide] of guides.entries()) {
    const preset = aspectGuide(allAspects[index]);
    assert.equal(typeof preset.instruction, 'string');
    assert.ok(preset.instruction.trim());
    assert.doesNotMatch(preset.instruction, /[?？\r\n]/);
    assert.ok(!('question' in preset) && !('alternatives' in preset));
    assert.equal(guide.question, preset.instruction);
    assert.ok(!('instruction' in guide) && !('alternatives' in guide));
    assert.deepEqual(guide.source, preset.source);
    if (guide.source) {
      assert.equal(typeof guide.source.title, 'string');
      assert.equal(typeof guide.source.note, 'string');
      assert.ok(guide.source.title.trim() && guide.source.note.trim());
      assert.ok(!('url' in guide.source));
    }
    assert.ok(!('mode' in guide) && !('decisions' in guide) && !('adopted' in guide));
  }
  for (const name of ['构图','视觉张力','空间逻辑']) {
    assert.ok(guides.find(guide => guide.name === name).source, name);
  }
  const single = JSON.parse((await run(' 空间逻辑 ')).stdout);
  assert.deepEqual(single, guides.find(g => g.name === '空间逻辑'));
  const attitude = JSON.parse((await run('表达态度')).stdout);
  assert.deepEqual(attitude, guides.find(g => g.name === '表达态度'));
  assert.match(attitude.question, /题材.*叙述姿态.*观者的情绪/);
  assert.equal(JSON.parse((await run('角色设计')).stdout).name,'角色设计');
  assert.deepEqual(JSON.parse((await run('--categories')).stdout), categories);
  assert.deepEqual(JSON.parse((await run('--contexts')).stdout), contextPresets);
  const product = JSON.parse((await run('视觉层级', '--context', '数字产品')).stdout);
  assert.equal(product.question, aspectGuide('视觉层级').instruction);
  assert.equal(product.context, '数字产品');
  assert.equal(product.contextInstruction, contextPresets.find(c => c.name === '数字产品').instruction);
  assert.ok(product.contextHint);
  assert.equal(product.contextHint, contextHint('视觉层级', '数字产品'));
  await assert.rejects(run('视觉层级', '--context', '未知领域'), /未知的创作语境/);
  for (const name of ['场景','角色','自定·角色设计','自定义光线']) await assert.rejects(run(name), /没有预设标签指南/);
  await assert.rejects(run('空间逻辑','观看方式'), /用法/);
  assert.equal(fs.existsSync(folder), false);
});

test('Codex CLI 给组和卡独立写入同一套标签，保留命名及混选行为', async t => {
  const dir = fixture(t);
  const app = await start(dir);
  const script = fileURLToPath(new URL('../moodboard.mjs', import.meta.url));
  const env = {...process.env, MDB_PORT: new URL(app.url).port, MDB_DATA_DIR: dir};
  const run = (...args) => promisify(execFile)(process.execPath, [script, ...args], {env, windowsHide:true});
  try {
    const help = await run('help');
    assert.match(help.stdout, /decision .*take\|avoid\|clear/);
    const asset = await app.post('/api/assets', picture);
    await app.op({type:'card.add', id:'clip', assetId:asset.id, poolId:'root', x:20, y:20, w:100, h:100});
    await app.op({type:'select', kind:'card', id:'clip'});
    let result = JSON.parse((await run('decision','selected','take','局部光线','左侧的反光')).stdout);
    assert.deepEqual(result.card.decisions,[{aspect:'局部光线',mode:'take',detail:'左侧的反光'}]);
    const beforeQuery = fs.readFileSync(path.join(dir,'board.json'));
    await run('labels','语境关系');
    assert.deepEqual(fs.readFileSync(path.join(dir,'board.json')),beforeQuery);
    assert.deepEqual(JSON.parse((await run('selected')).stdout),result);
    result = JSON.parse((await run('decision','clip','avoid','局部光线')).stdout);
    assert.deepEqual(result.card.decisions,[{aspect:'局部光线',mode:'avoid',detail:'左侧的反光'}]);
    result = JSON.parse((await run('decision','clip','clear','局部光线')).stdout);
    assert.deepEqual(result.card.decisions,[]);
    await app.op({type:'select.many', items:[{kind:'pool',id:'root'}, {kind:'card',id:'clip'}]});
    await assert.rejects(run('decision','selected','take','构图'), /多个对象/);
    await assert.rejects(run('tag','selected','构图'), /只选择图片/);
    await assert.rejects(run('group-name','selected','测试组'), /多个对象/);
    result = JSON.parse((await run('decision','root','take','构图','保留侧边留白')).stdout);
    assert.equal(result.kind,'pool');
    assert.deepEqual(result.pool.referenceTags.decisions,[{aspect:'构图',mode:'take',detail:'保留侧边留白'}]);
    await assert.rejects(run('group-name','clip','自定义名称'), /参考组/);
    result = JSON.parse((await run('group-name','root','自定义名称')).stdout);
    assert.equal(result.pool.title,'自定义名称');
    await app.op({type:'select',kind:'pool',id:'root'});
    result = JSON.parse((await run('group-name','selected','构图')).stdout);
    assert.equal(result.pool.title,'构图');
    await assert.rejects(run('tag','selected','构图'), /指定图片/);
    result = JSON.parse((await run('decision','selected','clear','构图')).stdout);
    assert.deepEqual(result.pool.referenceTags.decisions,[]);
    result = JSON.parse((await run('decision','selected','take','角色设计')).stdout);
    assert.deepEqual(result.pool.referenceTags.decisions,[{aspect:'角色',mode:'take'}]);
    assert.equal(result.pool.title,'构图');
    await run('tag','clip','构图');
    await app.op({type:'decision.set',kind:'card',id:'clip',aspect:'角色',mode:'avoid',detail:'旧卡原文'});
    result = JSON.parse((await run('decision','clip','take','角色设计')).stdout);
    assert.deepEqual(result.card.tags,['构图']);
    assert.deepEqual(result.card.decisions,[{aspect:'角色',mode:'take',detail:'旧卡原文'}]);
    await assert.rejects(run('decision','clip','bad','构图'), /用法/);
  } finally { await app.server.stop(); }
});

test('unchanged interface files can be reused across board and language switches', async t => {
  const app = await start(fixture(t));
  t.after(() => app.server.stop());
  const file = app.url + '/fonts/zhuque/zhuque-fangsong-regular.woff2';
  const initial = await fetch(file, { method: 'HEAD' });
  assert.equal(initial.status, 200);
  const etag = initial.headers.get('etag');
  assert.ok(etag);
  const fresh = await fetch(file, { headers: { 'If-None-Match': etag } });
  assert.equal(fresh.status, 304);
  assert.equal(await fresh.text(), '');
  const stale = await fetch(file, { method: 'HEAD', headers: { 'If-None-Match': 'W/"older"' } });
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get('etag'), etag);
  const state = await fetch(app.url + '/api/board', { headers: { 'If-None-Match': etag } });
  assert.equal(state.headers.get('cache-control'), 'no-store');
  assert.equal(state.status, 200);
  assert.ok((await state.json()).pools);
});
