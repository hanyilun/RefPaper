import assert from 'node:assert/strict';
import test from 'node:test';

// Node runs each test file in its own process. Select a viewer before loading
// the same modules used by the browser, without localizing the fixture itself.
process.env.MOODBOARD_LANG = 'en';
const { creativeBriefHtml, creativeBriefText } = await import('../public/creative-brief.js');
const { sourceFiles, annotationLabels } = await import('../public/reference-files.js');
const { boardPrints } = await import('../public/proofs.js');
const { allAspects } = await import('../public/lenses.js');
const { contextPresets } = await import('../public/vocabulary.js');

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO5+A9sAAAAASUVORK5CYII=';
const media = new Map([['a', pixel], ['b', pixel]]);

function fixture() {
  return {
    settings: { name: 'Studies', goal: 'Create a poster' },
    pools: [
      { id: 'root', title: 'Direction', referenceTags: { decisions: [{ aspect: '构图', mode: 'take' }] } },
      { id: 'detail', title: 'Subject', parentId: 'root' },
    ],
    assets: ['a', 'b'].map(id => ({ id, name: id + '.png', url: '/assets/' + id + '.png', width: 1, height: 1 })),
    cards: [
      { id: 'first', assetId: 'a', poolId: 'root' },
      { id: 'second', assetId: 'b', poolId: 'detail' },
      { id: 'third', assetId: 'a', poolId: 'detail', decisions: [{ aspect: '光线', mode: 'avoid' }] },
    ],
    annotations: [{ poolId: 'root', cardIds: ['third', 'first'], adopted: true, text: 'Keep both figures small.' }],
  };
}

test('English proofs, notes, ZIP and HTML agree on numbering for repeated originals', () => {
  const b = fixture();
  const files = sourceFiles(b);
  assert.equal(files.size, 2);
  assert.equal(files.get('a').name, 'images/Ref 1-a.png');
  assert.deepEqual(boardPrints(b).map(p => [p.label, p.number]), [['Ref 1', 1], ['Ref 2', 2], ['Ref 1', 1]]);
  assert.equal(annotationLabels(b.cards, b.pools).get('third').title, 'Ref 1 / 2 · Subject');
  const text = creativeBriefText(b);
  assert.match(text, /Group note +Ref 1 \(Direction \/ Subject\), Ref 1 \(Direction\)/);
  assert.match(text, /Group · Take[\s\S]*Subgroup +Subject[\s\S]*Image · Avoid/);
  const html = creativeBriefHtml(b, files, media);
  assert.match(html, /<html lang="en">/);
  assert.equal(html.split('<p class="copy">')[1].split('</p>')[0].replace(/<[^>]+>/g, ''), text);
  assert.equal(html.match(/<img /g).length, 2);
  assert.match(html, /href="#ref-1">View original Ref 1/);
});

test('English briefs localize every preset and context without rewriting stored keys', () => {
  const b = fixture();
  b.vocabulary = { contexts: contextPresets.map(c => c.name) };
  b.pools[0].referenceTags.decisions = allAspects.map(aspect => ({ aspect, mode: 'take' }));
  const original = structuredClone(b);
  const text = creativeBriefText(b);
  assert.match(text, /How to read the selected tags/);
  assert.doesNotMatch(text, /\p{Script=Han}/u);
  assert.doesNotMatch(creativeBriefHtml(b, sourceFiles(b), media), /\p{Script=Han}/u);
  assert.deepEqual(b, original);
});

test('English prompts preserve user text and escape markup in the standalone brief', () => {
  const b = fixture();
  b.cards[0].notes = [{ text: '采用 <主角>', adopted: true }, { text: '待定' }];
  b.cards[0].decisions = [{ aspect: '自定义词', mode: 'take', detail: '红色' }];
  const text = creativeBriefText(b);
  assert.match(text, /Image · Take +自定义词 · 红色/);
  assert.match(text, /Use in output +采用 <主角>\n +For discussion +待定/);
  const html = creativeBriefHtml(b, sourceFiles(b), media, '<script>保留原文</script>');
  assert.match(html, /&lt;script&gt;保留原文&lt;\/script&gt;/);
  assert.match(html, /采用 &lt;主角&gt;/);
  assert.doesNotMatch(html, /<script>|<主角>/);
});
