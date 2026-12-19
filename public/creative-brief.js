import { t } from './i18n.js';
import { sourceFiles } from './reference-files.js';
import { aspectGuide, aspectLabel, cardObservationTags, guideAttribution, vocabularyOf } from './lenses.js';
import { contextLabel, contextPresets } from './vocabulary.js';
import { adoptedNotesForGroup } from './group-notes.mjs';

const escape = (value) =>
  String(value ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const gap = t('　', '  ');
const listSeparator = t('、', ', ');
const decisionText = {
  group: { take: t('本组借用', 'Group · Take'), avoid: t('本组避开', 'Group · Avoid') },
  card: { take: t('本图借用', 'Image · Take'), avoid: t('本图避开', 'Image · Avoid') },
};
const discussion = t('待讨论', 'For discussion');
const groupNote = t('组说明', 'Group note');
const emptyGroup = t('暂无参考图', 'No references yet');
const briefTitle = t('创作简报', 'Creative brief');

function groupTitle(group, depth) {
  return (depth ? t('子组', 'Subgroup') : t('参考组', 'Group')) + gap + group.name;
}

export function chosenDecisions(decisions) {
  return Array.isArray(decisions) ? decisions.filter(d =>
    typeof d?.aspect === 'string' && d.aspect.trim() && (d.mode === 'take' || d.mode === 'avoid')) : [];
}

function decisionRows(decisions, scope) {
  return decisions.map(({aspect, mode, detail}) => [
    decisionText[scope][mode],
    aspectLabel(aspect) + (detail ? ' · ' + detail : ''),
  ]);
}

function cardRows(card, decisions) {
  const rows = decisionRows(decisions, 'card');
  const tags = cardObservationTags(card);
  if (tags.length) rows.push([discussion, tags.join(listSeparator)]);
  for (const note of card.notes ?? []) rows.push([note.adopted ? t('生成时采用', 'Use in output') : discussion, note.text]);
  return rows;
}

function describe(board, files) {
  const groupById = new Map();
  const roots = [];
  const refs = new Map();
  const useByCard = new Map();
  const aspects = new Map();
  const unnamed = board.pools.filter(pool => !pool.title.trim()).length;
  for (const [index, pool] of board.pools.entries()) {
    const name = pool.title.trim() || (t('未命名参考组', 'Untitled group') + (unnamed > 1 ? ' ' + (index + 1) : ''));
    const decisions = chosenDecisions(pool.referenceTags?.decisions);
    groupById.set(pool.id, {
      name, anchor: 'group-' + (index + 1), children: [], uses: [], decisions,
      rows: decisionRows(decisions, 'group'),
    });
  }
  for (const pool of board.pools) {
    const group = groupById.get(pool.id);
    const parent = groupById.get(pool.parentId);
    if (parent) parent.children.push(group);
    else roots.push(group);
  }
  for (const [id, { asset, label }] of files) {
    refs.set(id, { asset, label, anchor: 'ref-' + (refs.size + 1), uses: [] });
  }
  for (const card of board.cards) {
    const group = groupById.get(card.poolId);
    const ref = refs.get(card.assetId);
    if (!ref) throw new Error(t('找不到这张卡片对应的参考原图。', 'The original image for this card is missing.'));
    if (!group) throw new Error(t('找不到这张卡片所在的参考组。', 'The group for this card is missing.'));
    const decisions = chosenDecisions(card.decisions);
    const use = {
      ref, anchor: ref.anchor + '-use-' + (ref.uses.length + 1), decisions,
      rows: cardRows(card, decisions),
    };
    useByCard.set(card.id, use);
    group.uses.push(use);
    ref.uses.push(use);
  }
  function recordDecisions(item, source) {
    for (const { aspect, mode, detail } of item.decisions) {
      if (!aspects.has(aspect)) aspects.set(aspect, { take: [], avoid: [] });
      aspects.get(aspect)[mode].push({ anchor: item.anchor, source, detail });
    }
  }
  function describeBranch(group, path, ancestorHasChoices = false) {
    const groupPath = [...path, group.name];
    const location = groupPath.join(' / ');
    const branchHasChoices = ancestorHasChoices || group.decisions.length > 0;
    recordDecisions(group, t('参考组（' + location + '）', 'Group (' + location + ')'));
    const totals = new Map(), seen = new Map();
    for (const {ref} of group.uses) totals.set(ref, (totals.get(ref) ?? 0) + 1);
    for (const use of group.uses) {
      const ref = use.ref;
      const occurrence = (seen.get(ref) ?? 0) + 1;
      seen.set(ref, occurrence);
      const suffix = totals.get(ref) > 1 ? t(' · 用法 ', ' · use ') + occurrence : '';
      use.title = ref.label + gap + ref.asset.name + suffix;
      use.source = ref.label + t('（', ' (') + location + suffix + t('）', ')');
      use.emptyLabel = branchHasChoices ? t('沿用组取舍', 'Follow group choices') : t('仅作参考', 'Reference only');
      recordDecisions(use, use.source);
    }
    for (const child of group.children) describeBranch(child, groupPath, branchHasChoices);
  }
  for (const root of roots) describeBranch(root, []);
  for (const [id, group] of groupById) {
    group.notes = adoptedNotesForGroup(board, id).map(note => ({
      text: note.text,
      uses: note.cardIds.map(cardId => useByCard.get(cardId)),
    }));
  }
  const { name, goal, direction, constraints } = board.settings;
  // Contexts guide interpretation. Only explicit decisions have been recorded in aspects.
  const contexts = [...new Set(vocabularyOf(board).contexts)]
    .map(name => contextPresets.find(context => context.name === name)).filter(Boolean);
  const contextNames = contexts.map(context => context.name);
  return {
    roots, aspects, hasGroupChoices: [...groupById.values()].some(group => group.decisions.length > 0),
    contexts, contextNames,
    project: name?.trim() ?? '',
    intent: [
      [t('创作目标', 'Goal'), goal?.trim()],
      [t('整体方向', 'Overall direction'), direction?.trim()],
      [t('全局约束', 'Constraints'), constraints?.trim()],
      [t('创作语境', 'Context'), contextNames.map(contextLabel).join(listSeparator)],
    ].filter(([, text]) => text),
  };
}

function noteLabels(uses, html) {
  return uses.map(use => {
    const label = use.ref.uses.length > 1 ? use.source : use.ref.label;
    return html ? '<a href="#' + use.anchor + '">' + escape(label) + '</a>' : label;
  }).join(listSeparator);
}

// These lines are shared by the clipboard and the linked HTML brief.
function promptFrom(model, html = false) {
  const value = html ? escape : String;
  const lines = [];
  for (const [label, text] of model.intent) lines.push(label + gap + value(text));
  if (model.project) lines.push(t('项目', 'Project') + gap + value(model.project));
  if (model.hasGroupChoices) {
    lines.push(t(
      '读参考组标签时，先对照组内各图在该维度上的共性和差异。证据不足时保留差异，不强求统一。',
      'Compare each group’s originals for the tagged features. Note shared qualities and differences. Only infer a pattern when the images support it.'
    ));
    lines.push(t(
      '参考组的取舍适用于组内图片和子组。同一标签优先采用本图的取舍与说明，其次采用最近一级明确选过该标签的参考组。',
      'Group choices apply to all images and subgroups. For each tag, follow the image’s own choice and instructions first. Otherwise use the nearest group with an explicit choice.'
    ));
  }
  function writeRows(rows, indent) {
    for (const [label, content] of rows) {
      const text = String(content).replace(/\r?\n/g, '\n' + indent + '  ');
      lines.push(indent + label + gap + value(text));
    }
  }
  function link(text, anchor) {
    return html ? '<a href="#' + anchor + '">' + escape(text) + '</a>' : text;
  }
  function visit(group, depth) {
    const indent = '  '.repeat(depth);
    const title = groupTitle(group, depth);
    lines.push(indent + link(title, group.anchor));
    for (const { uses, text } of group.notes) {
      const refs = uses.length ? noteLabels(uses, html) + '\n' + indent + '    ' : '';
      lines.push(indent + '  ' + groupNote + gap + refs + value(text.replace(/\r?\n/g, '\n' + indent + '    ')));
    }
    writeRows(group.rows, indent + '  ');
    for (const use of group.uses) {
      lines.push(indent + '  ' + link(use.title, use.anchor));
      if (use.rows.length) writeRows(use.rows, indent + '    ');
      else lines.push(indent + '    ' + use.emptyLabel);
    }
    if (!group.uses.length && !group.children.length) lines.push(indent + '  ' + emptyGroup);
    for (const child of group.children) visit(child, depth + 1);
  }
  for (const root of model.roots) {
    if (lines.length) lines.push('');
    visit(root, 0);
  }
  const guideLines = [];
  for (const aspect of model.aspects.keys()) {
    const guide = aspectGuide(aspect, model.contextNames);
    if (!guide) continue;
    const name = value(aspectLabel(aspect));
    guideLines.push('', (html ? '<strong>' + name + '</strong>' : name) + gap + value(guide.instruction));
    const attribution = guideAttribution(guide);
    if (attribution) guideLines.push('  ' + value(attribution));
  }
  if (guideLines.length || model.contexts.length) {
    const heading = guideLines.length ? t('AI 读图说明（已选标签）', 'How to read the selected tags') : t('AI 读图说明（创作语境）', 'How to interpret the context');
    lines.push('', html ? '<strong>' + heading + '</strong>' : heading);
    if (model.aspects.size) {
      lines.push(t(
        '逐张对照原图，以创作目标和适用于这张图的具体说明为准。可分析其他维度来解释所选特征，未指定的维度只作判断依据，不自动借用。',
        'Read each original in light of the goal and image instructions. Use unmarked features only to help explain the selected ones.'
      ));
      lines.push(t(
        '找出最能体现所选维度的一处细节，判断换一套内容后，哪些关系仍会产生相近的效果。标为「借用」时，把这些特征迁移到目标作品。标为「避开」时，只排除该图在这一维度上的具体表现。',
        'For each tag, find a visible detail and identify what would give a different subject the same effect. For “Take”, carry those qualities into the work. For “Avoid”, exclude only this image’s treatment of the tagged feature.'
      ));
    } else {
      lines.push(t(
        '按创作目标理解下列语境。未指定借用范围时，将可从原图提取的特征列为候选。',
        'Interpret the following contexts in light of the goal. If no features are marked for use, propose candidates grounded in the originals.'
      ));
    }
    lines.push(t(
      '按「生成时采用」的备注执行，将「待讨论」的观察和缺乏图像依据的推断留作未定。任务要求生成图片时，把读图结果直接落实到画面。',
      'Follow notes marked “Use in output”. Leave “For discussion” notes and unsupported interpretations open. When generating an image, apply the selected qualities directly to the result.'
    ));
    if (model.contexts.length) lines.push('');
    for (const { name, instruction } of model.contexts) lines.push(value(contextLabel(name)) + gap + value(instruction));
    lines.push(...guideLines);
  }
  return lines.join('\n');
}

export function creativeBriefText(board, files = sourceFiles(board)) {
  return promptFrom(describe(board, files));
}

function dimensionTable(aspects) {
  if (!aspects.size) return '';
  function cell(items) {
    if (!items.length) return '<td class="empty">—</td>';
    return '<td><ul>' + items.map(({ source, anchor, detail }) =>
      '<li><a href="#' + anchor + '">' + escape(source) + '</a>' +
      (detail ? '<span class="detail">' + escape(detail) + '</span>' : '') + '</li>'
    ).join('') + '</ul></td>';
  }
  return '<section><h2>' + t('各维度的参考取舍', 'Choices by tag') + '</h2><table><thead><tr>' +
    '<th scope="col">' + t('维度', 'Tag') + '</th>' +
    '<th scope="col">' + t('借用', 'Take') + '</th><th scope="col">' + t('避开', 'Avoid') + '</th></tr></thead><tbody>' +
    [...aspects].map(([aspect, choices]) => '<tr><th scope="row">' + escape(aspectLabel(aspect)) +
      '</th>' + cell(choices.take) + cell(choices.avoid) + '</tr>').join('') + '</tbody></table></section>';
}

const imageData =
  /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[a-z\d+/]+={0,2}$/i;

function gallery(roots, dataUrls, includeNotes) {
  if (!roots.length) return '';
  const embedded = new Set();
  function rowsHtml(rows) {
    return rows.map(([label, value]) => '<div class="use-row"><strong>' + escape(label) +
      '</strong><span class="prose">' + escape(value) + '</span></div>').join('');
  }
  function imageUse(use) {
    const ref = use.ref;
    let image;
    if (embedded.has(ref)) {
      image = '<a class="original-link" href="#' + ref.anchor + '">' +
        t('查看' + escape(ref.label) + ' 的原图', 'View original ' + escape(ref.label)) + '</a>';
    } else {
      const data = dataUrls?.get(ref.asset.id);
      if (typeof data !== 'string' || !imageData.test(data))
        throw new Error(t('无法嵌入原图「' + ref.asset.name + '」。', 'Unable to embed “' + ref.asset.name + '”.'));
      embedded.add(ref);
      image = '<div class="image" id="' + ref.anchor + '"><img alt="' + escape(ref.asset.name) +
        '" src="' + data + '"></div>';
    }
    return '<article class="reference" id="' + use.anchor + '"><header><h4>' + escape(use.title) +
      '</h4></header>' + image + '<div class="use">' +
      (rowsHtml(use.rows) || '<p class="empty">' + use.emptyLabel + '</p>') + '</div></article>';
  }
  function groupSection(group, depth) {
    const title = groupTitle(group, depth);
    const header = '<h3 aria-level="' + (depth + 3) + '">' + escape(title) + '</h3>';
    const notes = includeNotes ? group.notes.map(({ uses, text }) =>
      '<div class="use-row"><strong>' + groupNote + '</strong><span class="prose">' +
      (uses.length ? noteLabels(uses, true) + '<br>' : '') + escape(text) + '</span></div>'
    ).join('') : '';
    const images = group.uses.length ? '<div class="references">' + group.uses.map(imageUse).join('') + '</div>' : '';
    const empty = !group.uses.length && !group.children.length ? '<p class="empty">' + emptyGroup + '</p>' : '';
    return '<section class="ref-group" id="' + group.anchor + '">' + header + notes + rowsHtml(group.rows) +
      images + empty + group.children.map(child => groupSection(child, depth + 1)).join('') + '</section>';
  }
  return '<section><h2>' + t('参考图与用法', 'References by group') + '</h2>' + roots.map(root => groupSection(root, 0)).join('') + '</section>';
}

const style = `
:root{color-scheme:light;font:15px/1.65 "Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;color:#2c3032;background:#f7f6f2}
*{box-sizing:border-box}body{margin:0}main{max-width:1070px;margin:auto;padding:54px clamp(18px,5vw,62px) 72px}
h1,h2,h3,h4,p,ul{margin:0}h1{font-size:clamp(28px,4vw,43px);letter-spacing:-.035em;line-height:1.2}h2{font-size:19px;margin-bottom:14px}
main>header{border-bottom:2px solid #333a37;padding-bottom:22px}main>header p{color:#58605a;font-size:13px;margin-bottom:6px}
main>section{margin-top:30px}h1,h3,h4,td,th,li,.copy,.prose{overflow-wrap:anywhere}
.intent,.references{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:18px}
.intent h2{font-size:13px;color:#506454;margin-bottom:5px}.prose,.detail,.copy,li{white-space:pre-wrap}
table{width:100%;border-collapse:collapse;table-layout:fixed;background:#fff}th,td{padding:10px 13px;vertical-align:top;text-align:left;border-bottom:1px solid #dcded7}
thead th{color:#46594d;background:#e9eee7;font-size:13px}th:first-child{width:21%}td ul{list-style:none;padding:0}
td li+li{margin-top:7px}a{color:#375b4b;text-underline-offset:3px;font-weight:600}.detail{display:block}.empty{color:#71796b}
.references{align-items:start}.reference{min-width:0;background:white;border:1px solid #dcded7;border-radius:9px;overflow:hidden}
.reference>header{padding:11px 14px}
h3{font-size:15px;font-weight:600}.image{display:grid;place-items:center;background:#eeede9}.image img{display:block;max-width:100%;max-height:460px;height:auto;width:auto}
.use{padding:13px 15px;border-top:1px solid #e6e7e0}
h4{font-size:14px}
.use-row{display:grid;grid-template-columns:6em minmax(0,1fr);gap:8px;font-size:13px;margin-top:7px}
.use-row strong{font-weight:500;color:#425c4c}
.copy{padding:16px;background:#fff;border:1px solid #dcded7;border-radius:6px;font-size:14px}
.copy a[href^="#group-"]{font-weight:700;color:#334e41;background:#edf2ec;padding:1px 4px;border-radius:3px;text-decoration:none}
.copy a[href^="#ref-"]{font-weight:550}.copy a:hover,.copy a:focus-visible{text-decoration:underline}
.ref-group{border-left:2px solid #b7c6b9;padding-left:clamp(8px,2vw,18px);margin:18px 0;scroll-margin:12px}
.ref-group>h3{font-size:17px;margin-bottom:8px}.ref-group .references{margin:12px 0}
.ref-group .ref-group{border-color:#d0d9d1}.ref-group:target>h3,.reference:target>header{background:#e7f0e5}
.ref-group .original-link{display:inline-block;margin:0 14px 10px}.ref-group .empty{font-size:13px}
@media(max-width:560px){main{padding-top:26px}th,td{padding:8px 6px;font-size:13px}.use-row{grid-template-columns:5.5em minmax(0,1fr)}}
html:lang(en) .use-row{grid-template-columns:minmax(5.5em,8em) minmax(0,1fr)}
@media(max-width:440px){html:lang(en) .use-row{grid-template-columns:1fr;gap:0}}
@media print{body{background:#fff}main{padding:0;max-width:none}.references{display:block}.reference{margin-bottom:15px}.image img{max-height:320px}.use,tr,.intent>div{break-inside:avoid}h2,h3,h4{break-after:avoid}}
`;

export function creativeBriefHtml(board, files = sourceFiles(board), dataUrls, taskText) {
  const model = describe(board, files);
  const defaultText = promptFrom(model);
  const task = taskText ?? defaultText;
  const isDefaultText = task === defaultText;
  const singleRootTitle = model.roots.length === 1 && board.pools.find(p => p.parentId == null)?.title.trim();
  const title = model.project || singleRootTitle || briefTitle;
  const instruction = task.trim()
    ? '<section><h2>' + t('给 AI 的话', 'AI prompt') + '</h2><p class="copy">' +
      (isDefaultText ? promptFrom(model, true) : escape(task)) + '</p></section>'
    : '';
  return (
    '<!doctype html><html lang="' + t('zh-CN', 'en') + '"><head><meta charset="utf-8">' +
    "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">" +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    escape(title) +
    '</title><style>' +
    style +
    '</style></head><body><main><header>' +
    (title !== briefTitle ? '<p>' + briefTitle + '</p>' : '') +
    '<h1>' +
    escape(title) +
    '</h1></header>' +
    instruction +
    (!isDefaultText && model.intent.length
      ? '<section class="intent">' +
        model.intent
          .map(
            ([label, value]) =>
              '<div><h2>' + label + '</h2><p class="prose">' + escape(value) + '</p></div>'
          )
          .join('') +
        '</section>'
      : '') +
    dimensionTable(model.aspects) +
    gallery(model.roots, dataUrls, !isDefaultText) +
    '</main></body></html>'
  );
}
