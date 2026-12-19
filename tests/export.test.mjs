import './locale-zh.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { boardPrompt, sourceFiles } from '../public/export-content.js';
import { creativeBriefText } from '../public/creative-brief.js';
import { makeZip } from '../public/zip.js';
import { captionFor } from '../public/reference-files.js';

function workspace() {
  return {
    settings: { name: '', goal: '', constraints: '' },
    pools: [
      { id: 'root', title: '', parentId: null, tags: [] },
      { id: 'child', title: '', parentId: 'root', tags: [] },
    ],
    assets: [
      { id: 'unused', name: 'unused.png', url: '/assets/unused.png' },
      { id: 'road', name: '门洞:地形?.png', url: '/assets/road.png' },
      { id: 'grass', name: '草地办公室.jpg', url: '/assets/grass.jpg' },
    ],
    cards: [],
  };
}
function card(id, assetId, poolId = 'root') {
  return { id, assetId, poolId, tags: [], notes: [] };
}

test('按卡片首次引用编号，原图文件名沿用相同编号，兼容 Windows', () => {
  const board = workspace();
  board.cards = [card('a', 'grass'), card('b', 'road'), card('c', 'grass', 'child')];
  const files = sourceFiles(board);
  assert.deepEqual([...files.keys()], ['grass', 'road']);
  assert.equal(files.get('grass').label, '图 1');
  assert.equal(files.get('grass').name, 'images/图 1-草地办公室.jpg');
  assert.equal(files.get('road').name, 'images/图 2-门洞_地形_.png');
  assert.throws(() => sourceFiles({ ...board, assets: [] }), /缺少原图/);
});

test('缩略图与卡片共用图号，网页占位标题的精简只用于显示', () => {
  assert.equal(captionFor('Pinterest 参考 07', '图 5'), '图 5');
  assert.equal(captionFor('未命名 Pin 图页面', '图 8'), '图 8');
  assert.equal(captionFor('Pinterest 参考 07'), 'Pinterest 参考 07');
  assert.equal(captionFor('"山间" Pin 图页面', '图 1'), '山间');
  assert.equal(captionFor('阁楼 | 12345678901234 Pin 图页面', '图 6'), '阁楼');
  assert.equal(captionFor('草地办公室.png', '图 2'), '草地办公室.png');
  assert.equal(captionFor('a'.repeat(32) + '.png', '图 3'), '图 3');
  const board = workspace();
  board.assets[2].name = 'Pinterest 参考 07';
  board.cards.push(card('a', 'grass'));
  assert.equal(sourceFiles(board).get('grass').name, 'images/图 1-Pinterest 参考 07.jpg');
});

test('旧文字入口沿用当前简报：按组放置同图的独立用法，旧组规则与观察不进入文字', () => {
  const b = workspace();
  b.settings.goal = '俯视游戏截图';
  b.pools[0].title = '场景';
  Object.assign(b.pools[1], {
    title: '侧光', tags: ['组上旧词'], sourceTag: '旧来源',
    decisions: [{ aspect: '构图', mode: 'avoid' }], notes: [{ text: '旧组建议', adopted: true }],
  });
  const first = card('a','grass'), repeated = card('b','grass','child');
  first.decisions = [{ aspect: '构图', mode: 'take', detail: '人物位于左侧' }];
  repeated.tags = ['侧光'];
  repeated.notes = [{ text: '让羊走过会场', adopted:true }];
  b.cards = [first,repeated];
  const files = sourceFiles(b);
  const text = boardPrompt(b, files);
  assert.equal(text, creativeBriefText(b, files));
  assert.match(text, /创作目标　俯视游戏截图[\s\S]*参考组　场景\n  图 1　草地办公室.jpg\n    本图借用　构图 · 人物位于左侧/);
  assert.match(text, /子组　侧光\n    图 1　草地办公室.jpg\n      待讨论　侧光\n      生成时采用　让羊走过会场/);
  assert.doesNotMatch(text, /本图避开|组上旧词|旧来源|旧组建议|prompt/);
});

test('旧文字入口保留空参考组、纯文字任务和空白板', () => {
  const b = workspace();
  b.pools[0].title = '场景';
  b.pools[1].title = '人物';
  b.pools[1].decisions = [{ aspect: '饱和度', mode:'avoid' }];
  assert.match(boardPrompt(b), /参考组　场景\n  子组　人物\n    暂无参考图$/);
  assert.doesNotMatch(boardPrompt(b), /饱和度|避开/);
  b.pools = [];
  assert.equal(boardPrompt(b),'');
  b.settings.goal = '音乐节海报';
  assert.match(boardPrompt(b), /^创作目标　音乐节海报$/);
});


test('ZIP 保留 UTF-8 路径、原文件字节、CRC 和中央目录偏移', async () => {
  const name = '参考/示例.png';
  const files = [{ name, blob: new Blob(['123456789']) }];
  const bytes = Buffer.from(await (await makeZip(files)).arrayBuffer());
  const end = bytes.length - 22;
  assert.equal(bytes.readUInt32LE(end), 0x06054b50);
  const directory = bytes.readUInt32LE(end + 16);
  assert.equal(bytes.readUInt32LE(directory), 0x02014b50);
  assert.equal(bytes.readUInt16LE(directory + 8), 0x800);
  const local = bytes.readUInt32LE(directory + 42);
  assert.equal(bytes.readUInt32LE(local), 0x04034b50);
  assert.equal(bytes.readUInt32LE(local + 14), 0xcbf43926);
  const pathLength = bytes.readUInt16LE(local + 26);
  assert.equal(bytes.toString('utf8', local + 30, local + 30 + pathLength), name);
  assert.equal(bytes.toString('utf8', local + 30 + pathLength, directory), '123456789');
});
