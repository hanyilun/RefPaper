import './locale-zh.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { creativeBriefHtml, creativeBriefText } from '../public/creative-brief.js';
import { sourceFiles } from '../public/export-content.js';
import { allAspects, aspectGuide, commonAspects } from '../public/lenses.js';
import { contextHint, contextPresets } from '../public/vocabulary.js';

const pixel =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+A9sAAAAASUVORK5CYII=';
const second = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';

function board() {
  return {
    settings: { name: '', goal: '', constraints: '' },
    pools: [
      { id: 'root', parentId: null, title: '草地办公室', tags: [] },
      { id: 'space', parentId: 'root', title: '空间关系', tags: ['尺度'] },
      { id: 'light', parentId: 'root', title: '光线', tags: [] },
    ],
    assets: ['office', 'grass', 'unused'].map((id) => ({
      id,
      name: id + '.png',
      url: '/assets/' + id + '.png',
    })),
    cards: [
      { id: 'room', assetId: 'office', poolId: 'space', tags: [], notes: [] },
      { id: 'desk', assetId: 'office', poolId: 'light', tags: [], notes: [] },
      { id: 'ground', assetId: 'grass', poolId: 'space', tags: [], notes: [] },
    ],
  };
}
const media = () =>
  new Map([
    ['office', pixel],
    ['grass', second],
  ]);

test('简报和图册都按父组、直属图片、子组顺序保留层级和多棵树', () => {
  const b = board();
  b.settings.goal = '游戏截图';
  b.settings.constraints = '横向画面';
  b.cards[2].poolId = 'root'; // The root's own image comes last in the flat cards array.
  b.pools.push({ id: 'deeper', parentId: 'space', title: '远景', tags: [] });
  b.pools.push({ id: 'second-root', parentId: null, title: '海报', tags: [] });
  const text = creativeBriefText(b);
  assert.match(text, /^创作目标　游戏截图\n全局约束　横向画面/);
  assert.match(text, /\n参考组　草地办公室\n  图 2　grass\.png\n    仅作参考\n  子组　空间关系/);
  assert.match(text, /空间关系\n    图 1　office\.png\n      仅作参考\n    子组　远景\n      暂无参考图\n  子组　光线/);
  assert.match(text, /光线\n    图 1　office\.png\n      仅作参考\n\n参考组　海报\n  暂无参考图$/);
  assert.doesNotMatch(text, /草地办公室 \/|prompt|请/);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const copy = html.split('<p class="copy">')[1].split('</p>')[0];
  assert.equal(copy.replace(/<[^>]+>/g, ''), text);
  assert.match(copy, /href="#group-1">参考组　草地办公室/);
  assert.match(copy, /href="#ref-1-use-2">图 1　office\.png/);
  const gallery = html.split('<h2>参考图与用法</h2>')[1];
  assert.match(gallery, /id="group-1"[\s\S]*id="ref-2-use-1"[\s\S]*id="group-2"[\s\S]*id="ref-1-use-1"[\s\S]*id="group-4"[\s\S]*id="group-3"[\s\S]*id="ref-1-use-2"[\s\S]*id="group-5"/);
  assert.match(gallery, /id="ref-1-use-1"[\s\S]*id="ref-1"><img/);
  assert.match(gallery, /id="ref-1-use-2"[\s\S]*href="#ref-1">查看图 1 的原图/);
  for (const src of [pixel, second]) assert.equal(html.split(src).length, 2);
  for (const [, anchor] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(html.includes('id="' + anchor + '"'));
  assert.doesNotMatch(html, /unused\.png|<details|<summary|\/assets\/|<script\b/);
});

test('旧组的取舍、来源、标签和笔记不进入简报；图片只携带本次引用自己的取舍和备注', () => {
  const b = board();
  b.pools[0].decisions = [
    { aspect: '色彩', mode: 'take', detail: '青绿' },
    { aspect: '纹理', mode: 'avoid', detail: '颗粒' },
  ];
  b.pools[1].decisions = [{ aspect: '色彩', mode: 'avoid', detail: '红色' }];
  b.pools[1].sourceTag = '旧来源';
  b.pools[1].notes = [{ text: '组内旧笔记', adopted: true }];
  b.cards[0].decisions = [{ aspect: '色彩', mode: 'take', detail: '灰绿' }];
  b.cards[0].notes = [{ text: '人继续开会。', adopted: true }, { text: '羊会不会太近？', adopted: false }];
  b.cards[0].tags = ['色彩', '空间关系', '视线'];
  b.cards[0].customAspects = ['天空'];
  b.pools[0].customAspects = ['耳机'];
  const text = creativeBriefText(b);
  assert.match(text, /参考组　草地办公室\n  子组　空间关系/);
  const [beforeSibling, sibling] = text.split('图 2　grass.png');
  const local = beforeSibling.split('图 1　office.png')[1];
  assert.match(local, /本图借用　色彩 · 灰绿/);
  assert.match(local, /待讨论　空间关系、视线/);
  assert.match(local, /生成时采用　人继续开会。/);
  assert.match(local, /待讨论　羊会不会太近？/);
  assert.doesNotMatch(local, /待讨论[^\n]*色彩/);
  assert.match(sibling, /仅作参考[\s\S]*子组　光线[\s\S]*图 1　office.png\n      仅作参考/);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  for (const result of [text, html])
    assert.doesNotMatch(result, /本组借用|本组避开|沿用组取舍|覆盖组取舍|组内旧笔记|旧来源|颗粒|纹理|青绿|红色|尺度|天空|耳机|prompt|确认/);
  assert.match(html, /给 AI 的话[\s\S]*<table>[\s\S]*<img\b/);
  const summary = html.split('<tbody>')[1].split('</tbody>')[0];
  assert.doesNotMatch(summary, /href="#group-/);
  assert.match(summary, /href="#ref-1-use-1">图 1（草地办公室 \/ 空间关系）/);
  assert.doesNotMatch(summary, /待讨论|视线|继续开会/);
});

test('同组内原图的独立用法与跨组编号均保留', () => {
  const b = board();
  b.cards[1].poolId = 'space';
  b.cards[0].decisions = [{ aspect: '光线', mode: 'take' }];
  b.cards[1].decisions = [{ aspect: '光线', mode: 'avoid' }];
  const text = creativeBriefText(b);
  assert.match(text, /图 1　office.png · 用法 1\n +本图借用　光线/);
  assert.match(text, /图 1　office.png · 用法 2\n +本图避开　光线/);
});

test('旧批注只写在最近的共同参考组，图号按说明中的顺序定位到具体用法', () => {
  const b = board();
  b.cards.push({ id: 'copy', assetId: 'office', poolId: 'space' });
  b.annotations = [
    { cardIds: ['desk', 'ground', 'copy', 'desk'], adopted: true, text: '室内外共享光线。\n保留桌角阴影。' },
    { cardIds: ['room', 'ground'], adopted: false, text: '不确定的判断' },
  ];
  const text = creativeBriefText(b);
  const html = creativeBriefHtml(b, sourceFiles(b), media(), text);
  assert.ok(text.startsWith('参考组　草地办公室\n  组说明　图 1（草地办公室 / 光线）、图 2、图 1（草地办公室 / 空间关系 · 用法 2）\n    室内外共享光线。\n    保留桌角阴影。\n  子组　空间关系'));
  for (const output of [text, html]) {
    assert.equal(output.split('室内外共享光线。').length, 2);
    assert.doesNotMatch(output, /不确定的判断|多图批注/);
  }
  const copy = html.split('<p class="copy">')[1].split('</p>')[0];
  assert.equal(copy.replace(/<[^>]+>/g, ''), text);
  const links = [...copy.split('组说明　')[1].split('\n')[0].matchAll(/href="#([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(links, ['ref-1-use-2', 'ref-2-use-1', 'ref-1-use-3']);
  for (const anchor of links) assert.ok(html.includes('id="' + anchor + '"'));
  assert.equal(html.split(pixel).length, 2);
});

test('无效与待讨论的说明不改变简报，改名和重排后按卡片 ID 关联并转义正文', () => {
  const b = board();
  const before = creativeBriefText(b);
  b.annotations = [
    { cardIds: ['desk', 'room'], text: '未确认' },
    { cardIds: ['desk', 'desk', 'missing'], adopted: true, text: '只剩一张图' },
  ];
  assert.equal(creativeBriefText(b), before);
  b.annotations.push({ cardIds: ['desk', 'ground'], adopted: true, text: '<script> & 光线' });
  b.pools[2].title = '<日光>';
  b.cards.reverse();
  const text = creativeBriefText(b);
  assert.match(text, /图 2（草地办公室 \/ <日光>）、图 1\n    <script> & 光线/);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  assert.doesNotMatch(html, /未确认|只剩一张图|<script>|<日光>/);
  assert.match(html, /href="#ref-2-use-1">图 2（草地办公室 \/ &lt;日光&gt;）<\/a>、<a href="#ref-1-use-1">图 1<\/a>\n    &lt;script&gt; &amp; 光线/);
});

test('整体方向紧接目标，组说明允许无图、单图和跨组，手改提示词后也保留对应顺序与链接', () => {
  const b = board();
  b.settings = { name: '小景', goal: '游戏截图', direction: ' 保持<旁观> ', constraints: '不出现标语' };
  b.annotations = [
    { poolId: 'root', cardIds: [], text: '人继续开会。\n羊继续吃草。', adopted: true },
    { poolId: 'space', cardIds: ['ground'], text: '草地越过门槛。', adopted: true },
    { poolId: 'space', cardIds: ['desk', 'room'], text: '两张图的<距离>。', adopted: true },
    { poolId: 'space', cardIds: [], text: '仅作备忘', adopted: false },
  ];
  const before = structuredClone(b);
  const text = creativeBriefText(b);
  assert.ok(text.startsWith('创作目标　游戏截图\n整体方向　保持<旁观>\n全局约束　不出现标语\n项目　小景'));
  assert.ok(text.includes('参考组　草地办公室\n  组说明　人继续开会。\n    羊继续吃草。\n  子组　空间关系\n    组说明　图 2\n      草地越过门槛。\n    组说明　图 1（草地办公室 / 光线）、图 1（草地办公室 / 空间关系）\n      两张图的<距离>。'));
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const edited = creativeBriefHtml(b, sourceFiles(b), media(), '保留原图。');
  assert.match(edited, /<p class="copy">保留原图。<\/p>/);
  assert.match(edited, /<h2>创作目标<\/h2>.*<h2>整体方向<\/h2>.*<h2>全局约束<\/h2>/);
  for (const result of [html, edited]) {
    assert.match(result, /保持&lt;旁观&gt;/);
    assert.match(result, /参考组　草地办公室[\s\S]*?人继续开会。[\s\S]*?子组　空间关系[\s\S]*?href="#ref-2-use-1">图 2<\/a>[\s\S]*?草地越过门槛。[\s\S]*?两张图的&lt;距离&gt;。/);
    assert.doesNotMatch(result, /多图批注|仅作备忘|<距离>|<旁观>/);
  }
  assert.deepEqual(b, before);
  b.cards = [];
  assert.match(creativeBriefText(b), /参考组　草地办公室\n  组说明　人继续开会。/);
});

test('组标签在层级中声明一次，卡片保留局部取舍，同图的另一处使用最近的组方向', () => {
  const b = board();
  b.pools[0].referenceTags = { decisions: [{ aspect: '配色', mode: 'take', detail: '大面积留白' }] };
  b.pools[1].referenceTags = { decisions: [
    { aspect: '配色', mode: 'avoid', detail: '本组避开蓝调' },
    { aspect: '光线', mode: 'clear', detail: '未选字段' },
  ] };
  b.pools[1].decisions = [{ aspect: '构图', mode: 'take', detail: '旧组字段' }];
  b.pools[2].referenceTags = { customAspects: ['旧纸边'] };
  b.cards[0].decisions = [{ aspect: '配色', mode: 'take', detail: '只借蓝色笔迹' }];
  b.pools.push({id: 'independent', title: '旁支', parentId: null});
  b.cards.push({...b.cards[2], id: 'other-use', poolId: 'independent'});
  const text = creativeBriefText(b);
  assert.match(text, /先对照组内各图.*共性和差异.*不强求统一/);
  assert.match(text, /同一标签优先采用本图的取舍与说明，其次采用最近一级明确选过该标签的参考组/);
  assert.match(text, /参考组　草地办公室\n  本组借用　配色 · 大面积留白\n  子组　空间关系\n    本组避开　配色 · 本组避开蓝调\n    图 1　office.png\n      本图借用　配色 · 只借蓝色笔迹/);
  assert.match(text, /图 2　grass.png\n      沿用组取舍\n  子组　光线\n    图 1　office.png\n      沿用组取舍/);
  assert.match(text, /参考组　旁支\n  图 2　grass.png\n    仅作参考/);
  assert.doesNotMatch(text, /旧组字段|旧纸边|未选字段/);
  for (const single of ['配色 · 大面积留白', '配色 · 本组避开蓝调', aspectGuide('配色').instruction])
    assert.equal(text.split(single).length, 2);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const table = html.split('<tbody>')[1].split('</tbody>')[0];
  assert.match(table, /href="#group-1">参考组（草地办公室）/);
  assert.match(table, /href="#group-2">参考组（草地办公室 \/ 空间关系）/);
  assert.match(table, /href="#ref-1-use-1">图 1（草地办公室 \/ 空间关系）/);
  const gallery = html.split('<h2>参考图与用法</h2>')[1];
  assert.match(gallery, /id="group-2"[\s\S]*?本组避开<\/strong><span class="prose">配色 · 本组避开蓝调[\s\S]*?id="ref-1-use-1"/);
  assert.doesNotMatch(html, /旧组字段|旧纸边|未选字段/);
});

test('空组和仅有自定义组标签时仍导出组要求，手改给 AI 的话后也能在图册找到组说明', () => {
  const b = board();
  b.cards = [];
  b.pools[1].referenceTags = { decisions: [{ aspect: '纸页边缘', mode: 'avoid', detail: '<翘边>' }] };
  const text = creativeBriefText(b);
  assert.match(text, /本组避开　纸页边缘 · <翘边>\n    暂无参考图/);
  assert.match(text, /最近一级明确选过该标签/);
  assert.doesNotMatch(text, /AI 读图说明/);
  b.pools[2].referenceTags = { decisions: [{ aspect: '媒介语言', mode: 'take' }] };
  assert.ok(creativeBriefText(b).includes(aspectGuide('媒介语言').instruction));
  const html = creativeBriefHtml(b, sourceFiles(b), media(), '先讨论空组的方向。');
  assert.equal(html.split('<p class="copy">')[1].split('</p>')[0], '先讨论空组的方向。');
  assert.ok(html.includes('纸页边缘 · &lt;翘边&gt;'));
  assert.doesNotMatch(html, /<翘边>|<img\b/);
});

test('给 AI 的话附上已选方向的执行指引，同一原图的两种取舍共用一份指引', () => {
  const b = board();
  b.cards[0].decisions = [
    { aspect: '视觉张力', mode: 'take', detail: '羊在场，人继续开会。' },
    { aspect: '角色设计', mode: 'take', detail: '自己定的同名方向' },
  ];
  b.cards[1].decisions = [{ aspect: '视觉张力', mode: 'avoid', detail: '人物摆拍' }];
  b.cards[2].decisions = [{ aspect: '空间逻辑', mode: 'avoid', detail: '穿过玻璃墙' }];
  b.cards[0].tags = ['行为逻辑'];
  b.cards[1].notes = [{ text: '演员是否需要直视镜头？', adopted: false }];
  b.cards[1].customAspects = ['观看方式'];
  b.pools[0].decisions = [{ aspect: '构图', mode: 'take' }];
  b.pools[1].sourceTag = '语境关系';

  const text = creativeBriefText(b);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const copy = html.split('<p class="copy">')[1].split('</p>')[0];
  const selected = ['视觉张力', '空间逻辑'];
  for (const result of [text, copy]) {
    assert.match(result, /具体说明[^。\n]*(?:为准|优先)/);
    assert.match(result, /借用[^。\n]*特征[^。\n]*(?:迁移|转化|带入)[^。\n]*目标/);
    assert.match(result, /避开[^。\n]*(?:排除|避开)[^。\n]*(?:该图|本图)[^。\n]*(?:维度|方面)/);
    assert.match(result, /生成时采用[^。\n]*(?:执行|要求|落实)/);
    assert.match(result, /待讨论[^。\n]*(?:依据|证据)[^。\n]*推断[^。\n]*(?:未定|待定)/);
    for (const aspect of selected) {
      const guide = aspectGuide(aspect);
      for (const part of [guide.instruction, guide.source.title, guide.source.note]) {
        assert.equal(result.split(part).length - 1, 1, part);
      }
    }
    for (const aspect of commonAspects.filter((key) => !selected.includes(key))) {
      assert.ok(!result.includes(aspectGuide(aspect).instruction), aspect);
    }
  }
  const [space, light] = text.split('子组　光线');
  assert.match(space, /子组　空间关系[\s\S]*图 1　office\.png[\s\S]*本图借用[^\n]*羊在场，人继续开会。/);
  assert.match(space, /图 2　grass\.png[\s\S]*本图避开[^\n]*穿过玻璃墙/);
  assert.match(light, /图 1　office\.png[\s\S]*本图避开[^\n]*人物摆拍/);
  assert.match(light, /待讨论[^\n]*演员是否需要直视镜头？/);
  assert.doesNotMatch(light, /生成时采用[^\n]*演员是否需要直视镜头？/);
});

test('所有预设的出处都以文字导出，保留图号目录跳转及用户原文中的网址', () => {
  const b = board();
  const url = 'https://example.com/my-image?view=side&frame=2';
  b.cards[0].notes = [{ text: '手动记录 ' + url, adopted: true }];
  b.cards[0].decisions = allAspects.map(aspect => ({aspect, mode:'take'}));
  const text = creativeBriefText(b);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const prompt = html.split('<p class="copy">')[1].split('</p>')[0];
  const plainCopy = prompt.replace(/<[^>]*>/g, '').replaceAll('&amp;', '&');
  for (const output of [text, plainCopy]) {
    assert.ok(output.includes('手动记录 ' + url));
    assert.doesNotMatch(output.replaceAll(url,''), /https?:\/\//i);
    for (const aspect of allAspects) {
      const {instruction, source} = aspectGuide(aspect);
      assert.equal(output.split(instruction).length - 1, 1, aspect);
      if (source) {
        assert.ok(output.includes(source.title), aspect);
        assert.ok(output.includes(source.note), aspect);
      }
    }
  }
  assert.match(prompt, /href="#group-/);
  assert.match(prompt, /href="#ref-/);
  for (const [,target] of html.matchAll(/href="([^"]+)"/g)) {
    if (target.replaceAll('&amp;', '&') !== url) {
      assert.ok(target.startsWith('#') && html.includes('id="' + target.slice(1) + '"'), target);
    }
  }
});

test('组合创作语境只改变读图方法，未勾选的常用词和语境推荐词不会进入取舍或指引', () => {
  const b = board();
  b.settings.goal = '界面设计';
  const contexts = ['数字产品', '平面设计'];
  b.vocabulary = { contexts, favorites: ['配色', '未选自定义'], custom: ['未选自定义'] };
  b.pools[0].referenceTags = { decisions: [{ aspect: '视觉层级', mode: 'take' }] };
  b.cards[0].decisions = [{ aspect: '视觉层级', mode: 'avoid' }, { aspect: '交互反馈', mode: 'take' }];
  b.cards[1].decisions = [{ aspect: '水洗边', mode: 'avoid' }];
  const before = structuredClone(b);
  const text = creativeBriefText(b);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const copy = html.split('<p class="copy">')[1].split('</p>')[0];
  assert.equal(copy.replace(/<[^>]+>/g, ''), text);
  assert.match(text, /^创作目标　界面设计\n创作语境　数字产品、平面设计/);
  assert.match(text, /本组借用　视觉层级[\s\S]*本图避开　视觉层级[\s\S]*本图借用　交互反馈[\s\S]*本图避开　水洗边/);
  assert.match(text, /未指定的维度只作判断依据，不自动借用/);
  assert.doesNotMatch(html, /未选自定义/);
  for (const { name, instruction } of contextPresets) {
    const hint = contextHint('视觉层级', name);
    assert.ok(hint, name);
    const count = contexts.includes(name) ? 1 : 0;
    assert.equal(text.split(instruction).length - 1, count, name);
    assert.equal(text.split(hint).length - 1, count, name);
  }
  for (const aspect of allAspects) {
    const selected = ['视觉层级', '交互反馈'].includes(aspect);
    assert.equal(text.split(aspectGuide(aspect).instruction).length - 1, selected ? 1 : 0, aspect);
  }
  assert.deepEqual(b, before);
});

test('单选语境不等于借用推荐词，移出常用的决策仍保留，手改提示词只保留语境名称', () => {
  const b = board();
  const { name, instruction } = contextPresets[0];
  b.vocabulary = { contexts: [name], favorites: ['视觉层级'], custom: [] };
  const noDecisions = creativeBriefHtml(b, sourceFiles(b), media());
  assert.ok(noDecisions.includes(instruction));
  assert.ok(!noDecisions.includes(aspectGuide('视觉层级').instruction));
  assert.doesNotMatch(noDecisions, /<table>|本图借用|本组借用|本图避开|本组避开/);
  b.cards[1].decisions = [{ aspect: '视觉层级', mode: 'take' }];
  const generated = creativeBriefText(b);
  b.vocabulary.favorites = [];
  assert.equal(creativeBriefText(b), generated);
  const html = creativeBriefHtml(b, sourceFiles(b), media(), '只看标记处。');
  assert.match(html, /<p class="copy">只看标记处。<\/p>/);
  assert.ok(html.includes('<h2>创作语境</h2><p class="prose">' + name + '</p>'));
  assert.ok(!html.includes(instruction));
  assert.ok(!html.includes(contextHint('视觉层级', name)));
});

test('未设置创作语境时按通用读图指引执行，切换语境只更新适用的读图指引', () => {
  const b = board();
  b.cards[0].decisions = [{ aspect: '视觉层级', mode: 'take' }];
  const original = creativeBriefText(b);
  assert.ok(original.includes(aspectGuide('视觉层级').instruction));
  assert.doesNotMatch(original, /创作语境/);
  b.vocabulary = { contexts: [], favorites: [], custom: [] };
  assert.equal(creativeBriefText(b), original);
  b.vocabulary.contexts = ['平面设计'];
  const graphic = creativeBriefText(b);
  b.vocabulary.contexts = ['游戏设计'];
  const game = creativeBriefText(b);
  assert.ok(graphic.includes(contextHint('视觉层级', '平面设计')));
  assert.ok(game.includes(contextHint('视觉层级', '游戏设计')));
  assert.ok(!game.includes(contextHint('视觉层级', '平面设计')));
});

test('手动从给 AI 的话删去指引后，HTML 逐字保留修改', () => {
  const b = board();
  b.cards[0].decisions = [{ aspect: '视觉张力', mode: 'take', detail: '继续开会' }];
  const files = sourceFiles(b);
  const generated = creativeBriefText(b, files);
  assert.ok(generated.includes(aspectGuide('视觉张力').instruction));
  const decision = generated.split('\n').find((line) => line.includes('继续开会'));
  const edited = decision + '\n\n  先讨论这张图。\n';
  const html = creativeBriefHtml(b, files, media(), edited);
  const copy = html.split('<p class="copy">')[1].split('</p>')[0];
  assert.equal(copy, edited);
});

test('图片上的角色和特效指向图片维度，与组名及旧自定义维度区分', () => {
  const b = board();
  b.pools[1].title = '角色';
  b.cards[0].decisions = [
    { aspect: '角色', mode: 'take' },
    { aspect: '特效', mode: 'avoid' },
    { aspect: '角色设计', mode: 'avoid', detail: '旧自定义' },
  ];
  const text = creativeBriefText(b);
  assert.match(text, /子组　角色\n/);
  assert.match(text, /本图借用　角色设计\n/);
  assert.match(text, /本图避开　特效表现\n/);
  assert.match(text, /本图避开　自定·角色设计 · 旧自定义/);
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  const table = html.split('<tbody>')[1].split('</tbody>')[0];
  for (const label of ['角色设计', '特效表现', '自定·角色设计'])
    assert.ok(table.includes('<th scope="row">' + label + '</th>'));
});

test('与组名称相同的图片观察按原话保留，组的属性不会随改名进入图片', () => {
  const b = board();
  const group = b.pools[1];
  group.sourceTag = '空间关系';
  group.tags = ['留白', '草地办公室'];
  b.cards[0].tags = ['空间关系', '尺度'];
  const text = creativeBriefText(b);
  assert.match(text, /子组　空间关系\n    图 1　office.png\n      待讨论　空间关系、尺度/);
  assert.doesNotMatch(text, /留白|待讨论[^\n]*草地办公室/);
  b.cards[0].tags = ['尺度'];
  group.title = '环境';
  const html = creativeBriefHtml(b, sourceFiles(b), media());
  assert.match(html, /子组　环境/);
  assert.doesNotMatch(html, /空间关系/);
});

test('仅有参考组的板也可导出，保留多层空组和未命名组', () => {
  const b = board();
  b.cards = [];
  b.pools[0].title = '';
  b.pools[1].title = '<声音>';
  b.pools[1].decisions = [{ aspect: '节奏', mode: 'avoid', detail: '过快' }];
  const text = creativeBriefText(b);
  assert.match(text, /参考组　未命名参考组\n  子组　<声音>\n    暂无参考图/);
  assert.match(text, /子组　光线\n    暂无参考图/);
  assert.doesNotMatch(text, /图 \d|创作目标|prompt|请/);
  const html = creativeBriefHtml(b);
  assert.match(html, /给 AI 的话[\s\S]*id="group-2"/);
  assert.doesNotMatch(html, /<声音>|<img\b|<table>|过快|节奏/);
});

test('自定义对话指令逐字保留，所有可编辑文字都只能作为文本，原图必须内嵌', () => {
  const b = board();
  const injected = '"></h3><script>alert(1)</script>';
  b.settings.name = injected;
  b.assets[0].name = injected + '.png';
  b.cards[0].tags = [injected];
  b.cards[0].decisions = [{ aspect: injected, mode: 'take', detail: injected }];
  b.cards[0].notes = [{ text: injected, adopted: true }];
  const edited = '先讨论左侧的构图。\n只问我一个问题 & ' + injected;
  const files = sourceFiles(b);
  const auto = creativeBriefHtml(b, files, media());
  assert.doesNotMatch(auto, /<script\b/i);
  const generated = auto.split('<p class="copy">')[1].split('</p>')[0];
  assert.match(generated, /<a href="#ref-1-use-1">图 1\s+&quot;&gt;&lt;\/h3&gt;&lt;script&gt;/);
  const html = creativeBriefHtml(b, files, media(), edited);
  assert.doesNotMatch(html, /<script\b/i);
  assert.match(html, /先讨论左侧的构图。\n只问我一个问题 &amp; &quot;&gt;&lt;\/h3&gt;&lt;script&gt;/);
  assert.match(html, /<h2>给 AI 的话<\/h2><p class="copy">先讨论左侧的构图。[\s\S]*<img\b/);
  assert.doesNotMatch(html, /<(?:details|summary)\b/);
  assert.doesNotMatch(html.split('<p class="copy">')[1].split('</p>')[0], /参考图用法|<a\b|<strong>/);
  assert.doesNotMatch(creativeBriefHtml(b, files, media(), ''), /给 AI 的话/);
  for (const malicious of [
    null,
    'https://example.com/office.png',
    pixel + '" onerror="alert(1)',
    'data:text/html;base64,YWI=',
  ]) {
    const images = media();
    images.set('office', malicious);
    assert.throws(() => creativeBriefHtml(b, files, images, edited), /无法嵌入原图/);
  }
});

test('空画板、文字任务和用户单独填写的对话指令均可导出', () => {
  const b = board();
  b.cards = [];
  b.pools = [];
  assert.equal(creativeBriefText(b), '');
  const empty = creativeBriefHtml(b, new Map(), new Map());
  assert.match(empty, /<h1>创作简报<\/h1>/);
  assert.doesNotMatch(empty, /<img|<details|<table>/);
  const custom = creativeBriefHtml(b, new Map(), new Map(), '帮我确定海报主题。');
  assert.match(custom, /帮我确定海报主题。/);
  b.settings.goal = '做一张音乐节海报';
  b.settings.constraints = '右上角留给日期';
  const text = creativeBriefText(b);
  assert.match(text, /创作目标\s+做一张音乐节海报[\s\S]*全局约束\s+右上角留给日期/);
  assert.doesNotMatch(text, /随附|参考图|图 1|prompt|请/);
  assert.match(creativeBriefHtml(b, new Map(), new Map()), /右上角留给日期/);
});
