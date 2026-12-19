import { t } from './i18n.js';
import { referenceLabel, referenceNumbers, annotationLabels, captionFor } from './reference-files.js';
import { aspectLabel, inheritedAspects } from './lenses.js';
import { icon } from './icons.js';
import { proofRows } from './proof-rows.mjs';
import { adoptedNotesForGroup } from './group-notes.mjs';

// One entry per placement. Only the light table coalesces repeated originals.
export function boardPrints(board) {
  const numbers = referenceNumbers(board.cards);
  const assets = new Map(board.assets.map(asset => [asset.id, asset]));
  const groups = new Map(board.pools.map(pool => [pool.id, pool.title]));
  const items = [];
  for (const card of board.cards) {
    const asset = assets.get(card.assetId);
    if (!asset) continue;
    const number = numbers.get(asset.id);
    items.push({ id: card.id, card, label: referenceLabel(number), number, src: asset.url,
      title: asset.name, group: groups.get(card.poolId), ratio: asset.width / asset.height || card.w / card.h || 1 });
  }
  return items;
}

// The group heading carries inherited directions once. Each print retains its
// own decisions, including any that override the heading.
export function groupDirections(pools, group) {
  return [...inheritedAspects(pools, group.id).values()].map(entry => ({
    ...entry.decision, origin: entry.group.id !== group.id ? entry.group.title || t('未命名组', 'Untitled group') : '',
  }));
}

export function proofGroupNotes(board, groupId, labels = annotationLabels(board.cards, board.pools)) {
  return adoptedNotesForGroup(board, groupId).map(note => ({
    text: note.text,
    refs: note.cardIds.map(id => ({ id, ...labels.get(id) })),
  }));
}

function element(tag, css, text) {
  const el = document.createElement(tag);
  el.className = css;
  if (text) el.textContent = text;
  return el;
}

function marks(decisions) {
  const list = element('div', 'proof-marks');
  for (const { aspect, mode, detail, origin } of decisions ?? []) {
    if (mode !== 'take' && mode !== 'avoid') continue;
    const mark = element('span', 'key-' + mode, aspectLabel(aspect));
    mark.title = [mode === 'take' ? t('借用', 'Take') : t('避开', 'Avoid'), mark.textContent, detail,
      origin && t('沿用「' + origin + '」', 'Inherited from ' + origin)].filter(Boolean).join(' · ');
    mark.setAttribute('aria-label', mark.title);
    mark.insertAdjacentHTML('beforeend', '<svg class="decision-ink" aria-hidden="true"><use href="./decision-ink.svg#'+mode+'"></use></svg>');
    list.append(mark);
  }
  return list;
}

export function createProofs(root, { inspect, locate, toggle }) {
  let lastKey, sections = [], previousWidth;
  function highlight(board) {
    const chosen = new Set((board.selectionItems ?? [board.selection]).filter(Boolean).map(s => s.id));
    for (const figure of root.querySelectorAll('.proof')) {
      const selected = chosen.has(figure.dataset.print);
      figure.classList.toggle('is-selected', selected);
      figure.querySelector('.proof-photo').setAttribute('aria-pressed', String(selected));
    }
  }
  function print(item, label) {
    const { id, card, title, src } = item;
    const figure = element('figure', 'proof');
    figure.style.setProperty('--ratio', item.ratio);
    figure.dataset.print = id;
    figure.dataset.original = card.assetId;
    const button = element('button', 'proof-photo');
    const image = document.createElement('img');
    image.alt = captionFor(title || '', label) || label;
    image.src = src;
    image.draggable = false;
    image.loading = 'lazy';
    button.title = t('灯箱查看 · ', 'Open in light table · ') + label;
    button.append(image);
    button.onclick = event => {
      if (event.shiftKey || event.ctrlKey || event.metaKey) {
        toggle(id);
        root.focus({ preventScroll: true });
      } else inspect(id);
    };
    const caption = element('figcaption', 'proof-caption');
    const index = element('button', 'proof-number', label);
    index.insertAdjacentHTML('beforeend', icon('canvas'));
    index.title = t('定位卡片 · ', 'Locate card · ') + label;
    index.onclick = () => locate(id);
    caption.append(index, marks(card.decisions));
    figure.append(button, caption);
    for (const note of card.notes ?? []) {
      if (note.adopted) figure.append(element('p', 'proof-note', note.text));
    }
    return figure;
  }
  function groupNote({ text, refs }) {
    const note = element('p', 'proof-group-note');
    for (const { id, label, title } of refs) {
      const link = element('button', 'proof-number', label);
      link.title = t('定位卡片 · ', 'Locate card · ') + title;
      link.setAttribute('aria-label', link.title);
      link.onclick = () => locate(id);
      note.append(link);
    }
    note.append(text);
    return note;
  }
  function arrange() {
    if (root.hidden || !sections.length) return;
    if (!root.clientWidth || root.clientWidth === previousWidth) return;
    previousWidth = root.clientWidth;
    const widths = sections.map(s => s.grid.clientWidth);
    for (const [at, { grid, pictures }] of sections.entries()) {
      const ratios = pictures.map(p => Math.max(.55, Math.min(3.5, p.ratio)));
      const rows = proofRows(ratios, widths[at], Number.parseFloat(getComputedStyle(grid).columnGap));
      let i = 0;
      for (const { count, height } of rows) {
        for (let n = 0; n < count; n++, i++) {
          const tile = grid.children[i];
          tile.style.setProperty('--print-width', height * ratios[i] + 'px');
          tile.style.setProperty('--print-height', height + 'px');
        }
      }
    }
  }
  new ResizeObserver(arrange).observe(root);
  function render(board) {
    const items = boardPrints(board);
    const groups = new Map(board.pools.map(p => [p.id, p]));
    const byGroup = new Map();
    for (const item of items) {
      if (!byGroup.has(item.card.poolId)) byGroup.set(item.card.poolId, []);
      byGroup.get(item.card.poolId).push(item);
    }
    // Camera and focus changes should never reset a reading position.
    const key = JSON.stringify([board.settings.name, board.annotations, board.pools.map(p => [p.id, p.parentId, p.title, p.referenceTags]),
      items.map(p => [p.id, p.card.poolId, p.title, p.src, p.card.decisions, p.card.notes])]);
    if (lastKey === key) { highlight(board); arrange(); return; }
    const top = root.scrollTop;
    lastKey = key;
    previousWidth = null;
    sections = [];
    const sheet = element('div', 'proof-sheet');
    const labels = annotationLabels(board.cards, board.pools);
    const pending = new Set(groups.keys());
    const children = new Map();
    for (const p of board.pools) {
      if (!children.has(p.parentId)) children.set(p.parentId, []);
      children.get(p.parentId).push(p);
    }
    function appendGroup(group, pictures, notes) {
      const section = element('section', 'proof-section');
      const header = element('header', 'proof-head');
      const trail = [], seen = new Set([group.id]);
      for (let p = groups.get(group.parentId); p && !seen.has(p.id); p = groups.get(p.parentId)) {
        trail.unshift(p.title || t('未命名组', 'Untitled group'));
        seen.add(p.id);
      }
      if (trail.length || byGroup.size > 1) header.append(element('p', 'proof-trail', trail.join('  /  ') || board.settings.name));
      const title = element('h2', '', group.title || t('未命名组', 'Untitled group'));
      header.append(title, marks(groupDirections(board.pools, group)));
      if (pictures.length) header.append(element('span', 'proof-count', pictures.length + t(' 张', pictures.length === 1 ? ' print' : ' prints')));
      if (notes.length) {
        const lines = element('div', 'proof-group-notes');
        lines.setAttribute('role', 'group');
        lines.setAttribute('aria-label', t('组说明', 'Group notes'));
        lines.append(...notes.map(groupNote));
        header.append(lines);
      }
      const grid = element('div', 'proof-grid');
      grid.append(...pictures.map(item => print(item, labels.get(item.id).label)));
      section.append(header, grid);
      sections.push({ section, grid, pictures });
    }
    const roots = board.pools.filter(p => !groups.has(p.parentId));
    const stack = [...roots, ...board.pools].reverse();
    while (stack.length) {
      const group = stack.pop();
      if (!pending.delete(group.id)) continue;
      const pictures = byGroup.get(group.id) ?? [];
      const notes = proofGroupNotes(board, group.id, labels);
      if (pictures.length || notes.length) appendGroup(group, pictures, notes);
      const nested = children.get(group.id);
      if (nested) stack.push(...nested.slice().reverse());
    }
    // Allocate space to short groups by the combined proportions of their prints.
    const short = section => section?.pictures.length > 0 && section.pictures.length <= 3;
    for (let i = 0; i < sections.length;) {
      const spread = element('div', 'proof-spread');
      let count = 1;
      if (short(sections[i]) && short(sections[i + 1])) {
        count = short(sections[i + 2]) && (sections.length - i) % 2 ? 3 : 2;
      }
      for (const { section, pictures } of sections.slice(i, i + count)) {
        const weight = pictures.reduce((n, p) => n + Math.min(p.ratio, 2), 0);
        section.style.setProperty('--share', Math.max(1.2, Math.min(3.6, weight)));
        spread.append(section);
      }
      i += count;
      sheet.append(spread);
    }
    root.replaceChildren(sheet);
    highlight(board);
    arrange();
    root.scrollTop = top;
  }
  return { render };
}
