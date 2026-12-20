import { saveOnExit } from './runtime.js';
import { t } from './i18n.js';
import { cardFooterHeight, cardFrameLeft, cardFrameWidth, fitPool, layoutForDisplay, noteHeight, poolFooterLayout,
  POOL_HEADER as HEADER, POOL_PADDING, POOL_TAG_HEADING, POOL_TAG_BOTTOM } from './pool-layout.mjs';
import { createCardTags, closeTagDrawer } from './card-tags.js';
import { createGroupDescription } from './group-description.js';
import { notesForGroup } from './group-notes.mjs';
import { acceptImageDrop } from './drop-effect.js';
import { createGroupHeading } from './group-heading.js';
import { captionFor, referenceLabels, annotationLabels } from './reference-files.js';
import { cardObservationTags } from './lenses.js';
import { childAt, connectionRoutes, placeChildNear } from './connection-geometry.mjs';
import { groupColors } from './group-colors.mjs';
import { resizePhotoFromCorner } from './photo-size.mjs';
import { icon } from './icons.js';
import { archiveOrigin, cameraFrame, frameCamera, MIN_ZOOM, visibleArchiveView } from './canvas-camera.mjs';

// All document positions are in board units. Card positions begin below the pool header.
const DEFAULT_POOL = { w: 440, h: 398 };
const MIN_POOL = { w: 250, h: 182 };
const MAX_ZOOM = 3;
const NS = 'http://www.w3.org/2000/svg';

function node(tag, className, text) {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text !== undefined) result.textContent = text;
  return result;
}

const icons = {
  down: '<path d="m6 9 6 6 6-6"/>',
  dots: '<circle cx="5" cy="12" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="19" cy="12" r="1" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  adopted: '<path d="m4 12 5 5 11-11"/>',
  expand: '<path d="m6 19 13-13m-6 0h6v6"/>',
};

function svgIcon(name) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.6');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = icons[name];
  return svg;
}

function button(cls, label, icon) {
  const result = node('button', cls);
  result.type = 'button';
  result.setAttribute('aria-label', label);
  result.title = label;
  if (icon) result.append(svgIcon(icon));
  return result;
}

function svgElement(name, attrs) {
  const el = document.createElementNS(NS, name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  return el;
}

function boardIntro() {
  const intro = node('div', 'mdb-board-intro');
  const mark = (mode, word) => {
    const label = node('span', 'key-' + mode, word);
    const ink = svgElement('svg', { class: 'decision-ink', 'aria-hidden': 'true' });
    ink.append(svgElement('use', { href: './decision-ink.svg#' + mode }));
    label.append(ink);
    return label;
  };
  intro.append(node('span', 'mdb-intro-title', t('把参考图变成一份创作简报', 'Turn references into a visual brief.')),
    t('让合作者和 AI 看懂你想', 'Show collaborators and AI what to '),
    mark('take', t('借用', 'borrow')), t('什么，想', ' and what to '), mark('avoid', t('避开', 'avoid')), t('什么。', '.'));
  return intro;
}

function clamp(value, lo, hi) { return Math.max(lo, Math.min(value, Math.max(lo, hi))); }
function rounded(n) { return Math.round(n * 100) / 100; }
function place(el, x, y) { el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }
function size(el, w, h) { el.style.width = w + 'px'; el.style.height = h + 'px'; }
function newId() { return 'pool-' + crypto.randomUUID(); }

export function createCanvas({ browser, viewport, getWorkspace, mutate, onSelect, onSelectMany, onFiles, onError, onView, onRemovePool, onCardMenu, onEdit, onSaveState, onDescribe, onAddAspect }) {
  let board = null;
  let labels = new Map();
  let camera = { x: 0, y: 0, zoom: 1 };
  let displayedZoom;
  let hasView = false;
  let followsInitialCenter = true;
  let viewTimer;
  let gesture = null;
  let highlightedPool = null;
  let pendingSelection = null;
  let located = null;
  let renderQueued = false;
  let pendingPreview = null;
  const listeners = new AbortController();
  const opts = { signal: listeners.signal };
  const world = node('div', 'mdb-world');
  const wires = document.createElementNS(NS, 'svg');
  wires.setAttribute('class', 'mdb-wires');
  wires.setAttribute('aria-hidden', 'true');
  const poolLayer = node('div', 'mdb-pools');
  const marquee = node('div', 'mdb-marquee');
  marquee.hidden = true;
  const poolViews = new Map();
  const cardViews = new Map();
  let lastDrop = null;

  viewport.classList.add('mdb-viewport');
  viewport.style.setProperty('--pool-header', HEADER + 'px');
  viewport.style.setProperty('--pool-tag-inset', (POOL_PADDING - 1) + 'px');
  viewport.style.setProperty('--pool-tag-heading', POOL_TAG_HEADING + 'px');
  viewport.style.setProperty('--pool-tag-bottom', (POOL_TAG_BOTTOM - 1) + 'px');
  if (!viewport.hasAttribute('tabindex')) viewport.tabIndex = 0;
  viewport.setAttribute('aria-label', t('参考画板。左键拖动框选，中键拖动平移。', 'Reference board. Drag to select. Drag with the middle button to pan.'));
  world.append(wires, poolLayer, marquee);
  viewport.append(world);

  const fail = reason => onError?.(reason instanceof Error ? reason.message : String(reason));
  function run(action) { Promise.resolve().then(action).catch(fail); }
  function shown() { return gesture?.previewDoc || pendingPreview?.doc || board; }
  function selection() {
    return pendingSelection?.items ?? board?.selectionItems ?? (board?.selection ? [board.selection] : []);
  }
  function selected(items, kind, id) { return items.some(item => item.kind === kind && item.id === id); }
  // Only explicit framing actions target the unobscured area. Pointer coordinates
  // and the CSS transform always refer to the whole viewport.
  function workspace() {
    return cameraFrame(viewport.clientWidth, viewport.clientHeight, getWorkspace?.());
  }
  function centerPoint() {
    const { cx, cy } = workspace();
    return { x: (cx - camera.x) / camera.zoom, y: (cy - camera.y) / camera.zoom };
  }
  function savedOrigin() {
    return getWorkspace ? archiveOrigin(viewport.clientWidth) : 0;
  }
  function worldAt(clientX, clientY) {
    const rect = viewport.getBoundingClientRect();
    return { x: (clientX - rect.left - camera.x) / camera.zoom, y: (clientY - rect.top - camera.y) / camera.zoom };
  }
  function poolById(id) {
    return shown()?.pools.find(p => p.id === id);
  }
  function cardById(id) {
    return shown()?.cards.find(c => c.id === id);
  }
  function getAnchor(kind, id, mode) {
    const view = (kind === 'pool' ? poolViews : cardViews).get(id);
    if (!view) return null;
    if (mode === 'decisions') return view.tags.handle ?? view.tags.el.querySelector('.mdb-aspect-guide');
    return view.header || view.photo;
  }
  function edit(kind, id, mode, anchor, event) {
    if (event && (event.shiftKey || event.ctrlKey || event.metaKey)) {
      const current = selection();
      selectItems(selected(current, kind, id) ? current.filter(item => item.id !== id) : [...current, { kind, id }]);
      return;
    }
    onEdit?.(kind, id, mode, anchor || getAnchor(kind, id, mode));
  }
  function reportCamera() {
    closeTagDrawer();
    if (displayedZoom !== camera.zoom) {
      displayedZoom = camera.zoom;
      viewport.style.setProperty('--view-px', 1 / camera.zoom + 'px');
    }
    world.style.transform = 'translate(' + camera.x + 'px,' + camera.y + 'px) scale(' + camera.zoom + ')';
    onView?.({ ...camera });
  }
  function cameraFields() {
    return { x: rounded(camera.x - savedOrigin()), y: rounded(camera.y), zoom: rounded(camera.zoom * 100) / 100 };
  }
  function commitCamera() {
    clearTimeout(viewTimer);
    viewTimer = setTimeout(() => flushCamera().catch(fail), 160);
  }
  async function flushCamera() {
    if (!viewTimer) return;
    clearTimeout(viewTimer);
    viewTimer = undefined;
    await mutate('viewport.set', cameraFields());
  }
  window.addEventListener('pagehide', () => {
    if (!viewTimer) return;
    clearTimeout(viewTimer);
    viewTimer = undefined;
    saveOnExit({ type: 'viewport.set', ...cameraFields() }, browser);
  }, opts);
  function selectItems(items) {
    const current = selection();
    if (current.length === items.length && current.every((s,i) => s.id === items[i].id && s.kind === items[i].kind)) {
      draw(); return;
    }
    const job = { items };
    pendingSelection = job; draw();
    run(async () => {
      try {
        if (onSelectMany) await onSelectMany(items);
        else await onSelect?.(items[0]?.kind ?? null, items[0]?.id ?? null);
      } finally {
        if (pendingSelection === job) pendingSelection = null;
        if (!gesture) draw();
      }
    });
  }
  function select(kind, id) { selectItems([{ kind, id }]); }
  function togglePrint(id) {
    const cards = selection().filter(s => s.kind === 'card');
    selectItems(cards.some(s => s.id === id) ? cards.filter(s => s.id !== id) : [...cards, { kind: 'card', id }]);
  }
  function defaultCamera() {
    const root = poolById('root') || board?.pools[0] || { x: 0, y: 0, ...DEFAULT_POOL };
    return frameCamera(workspace(), root, { maxZoom: 1, marginY: 65 });
  }
  function initView() {
    if (hasView || !board || !viewport.clientWidth || !viewport.clientHeight) return;
    hasView = true;
    recenterInitial();
  }
  function recenterInitial() {
    if (!hasView || !followsInitialCenter || gesture || viewport.inert) return;
    const saved = visibleArchiveView(board.viewport, savedOrigin(), viewport.clientWidth,
      viewport.clientHeight, board.pools.map(p => poolById(p.id)));
    followsInitialCenter = !saved;
    camera = saved || defaultCamera();
    reportCamera();
  }
  function adoptView(next) {
    if (!board) return;
    followsInitialCenter = false;
    camera = next;
    reportCamera();
    commitCamera();
  }
  function zoomBy(factor, clientX, clientY) {
    if (!board || !Number.isFinite(factor) || factor <= 0) return;
    const fromToolbar = clientX === undefined || clientY === undefined;
    const bounds = fromToolbar ? workspace() : viewport.getBoundingClientRect();
    const sx = fromToolbar ? bounds.cx : clientX - bounds.left;
    const sy = fromToolbar ? bounds.cy : clientY - bounds.top;
    const zoom = clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    adoptView({ x: sx - (sx - camera.x) * zoom / camera.zoom, y: sy - (sy - camera.y) * zoom / camera.zoom, zoom });
  }
  function fit() {
    if (!board?.pools.length) return;
    const pools = board.pools.map(p => poolById(p.id));
    const left = Math.min(...pools.map(p => p.x)), right = Math.max(...pools.map(p => p.x + p.w));
    const top = Math.min(...pools.map(p => p.y)), bottom = Math.max(...pools.map(p => p.y + p.h + 18));
    adoptView(frameCamera(workspace(), { x: left, y: top, w: right - left, h: bottom - top }, { marginY: 46 }));
  }
  function showDescription(id, last = false) {
    const pool = poolById(id);
    if (!pool || gesture) return;
    const list = poolViews.get(id)?.description.el.querySelector('.group-note-list');
    if (last && list) list.scrollTop = list.scrollHeight;
    const notes = notesForGroup(board, id);
    const layout = poolFooterLayout(pool, pool.w, notes, board.vocabulary);
    const area = workspace();
    const x = pool.x + POOL_PADDING, y = pool.y + pool.h - layout.height;
    const left = camera.x + x * camera.zoom, top = camera.y + y * camera.zoom;
    if (camera.zoom < .8 || left < area.left + 4 || top < area.top + 4 ||
        left + layout.description * camera.zoom > area.right || top + layout.noteHeight * camera.zoom > area.bottom) {
      adoptView(frameCamera(area, { x, y, w: layout.description, h: layout.noteHeight },
        { maxZoom: clamp(camera.zoom, 1, 1.6), marginX: 30, marginY: 30 }));
    }
    viewport.focus({ preventScroll: true });
  }
  function centerOn(id) {
    const card = cardById(id), p = poolById(card?.poolId ?? id);
    if (!p) return;
    const cx = p.x + (card ? card.x + card.w / 2 : p.w / 2);
    const cy = p.y + (card ? HEADER + card.y + card.h / 2 : p.h / 2);
    const area = workspace();
    adoptView({ ...camera, x: area.cx - cx * camera.zoom, y: area.cy - cy * camera.zoom });
  }
  // Jump from a print to the same occurrence, including its annotation area.
  function showCard(id) {
    const card = cardById(id), pool = poolById(card?.poolId);
    if (!pool || !card || gesture) return;
    adoptView(frameCamera(workspace(), {
      x: pool.x + cardFrameLeft(card), y: pool.y + HEADER + card.y,
      w: cardFrameWidth(card), h: card.h + cardFooterHeight(card),
    }, { marginY: 39 }));
    located = { id, z: card.z };
    select('card', id);
    viewport.focus({ preventScroll: true });
  }
  function showGroup(id) {
    const pool = poolById(id);
    if (!pool || gesture) return;
    adoptView(frameCamera(workspace(), pool, { maxZoom: 1.15 }));
    select('pool', id);
    viewport.focus({ preventScroll: true });
  }
  function pointForPool(id) {
    const p = poolById(id);
    return p ? { x: 20, y: 16 } : { x: 0, y: 0 };
  }
  function getDropTarget() {
    const s = selection()[0];
    const id = (s?.kind === 'card' ? cardById(s.id)?.poolId : s?.id) || board?.pools[0]?.id || null;
    if (!id) {
      const center = centerPoint();
      const point = { worldX: center.x, worldY: center.y, parentId: null };
      return { poolId: null, ...point, point };
    }
    const point = lastDrop?.poolId === id ? { ...lastDrop.point } : pointForPool(id);
    return { poolId: id, ...point, point };
  }
  const pendingChildren = new Set();
  async function newChild(parentId, point = null, id = newId()) {
    const parent = poolById(parentId);
    if (!parent && parentId != null) return;
    const w = DEFAULT_POOL.w, h = DEFAULT_POOL.h;
    const { x, y } = parent && !point ? placeChildNear(parent, DEFAULT_POOL, [...shown().pools, ...pendingChildren])
      : childAt(point ?? centerPoint(), parent, DEFAULT_POOL);
    const values = { id, parentId, title: '', x, y, w, h, selectNew: true };
    // A second click may arrive before the previous group's saved frame is rendered.
    pendingChildren.add(values);
    try {
      await mutate('pool.add', values);
    } finally {
      pendingChildren.delete(values);
    }
    const area = workspace();
    const pool = poolById(id);
    if (pool && !point) {
      // A click asks us to place the child. Allow the whole sheet to be read.
      const left = camera.x + pool.x * camera.zoom, top = camera.y + pool.y * camera.zoom;
      if (left < area.left || top < area.top || left + pool.w * camera.zoom > area.right ||
          top + pool.h * camera.zoom > area.bottom) {
        adoptView(frameCamera(area, pool, { maxZoom: camera.zoom }));
      }
    } else if (pool) {
      // For a hand-placed child, preserve the chosen scale and position unless
      // its header would be out of reach.
      const cy = camera.y + (pool.y + HEADER) * camera.zoom;
      const cx = camera.x + (pool.x + pool.w / 2) * camera.zoom;
      if (cy > area.bottom - 60 || cy < area.top + 30 || cx < area.left + 50 || cx > area.right - 50) centerOn(id);
    }
    return id;
  }

  function makeTags(kind, id) {
    return createCardTags({
      kind, id, mutate, onSelect: select, onError: fail, onAddAspect, getVocabulary: () => board?.vocabulary,
      onOpenGuide: anchor => edit(kind, id, 'decisions', anchor),
    });
  }
  async function receiveFiles(input, poolId, point) {
    // Both the native file picker and drop data need the original user event.
    try { await onFiles?.(input, poolId, point); } catch (error) { fail(error); }
  }
  function makePool(id) {
    const el = node('section', 'mdb-pool');
    el.dataset.poolId = id;
    const paper = node('span', 'mdb-pool-sheet');
    paper.setAttribute('aria-hidden', 'true');
    const heading = createGroupHeading({
      select: () => select('pool', id),
      describe: () => notesForGroup(board, id).length ? showDescription(id) : onDescribe({ poolId: id }),
      rename: title => mutate('pool.patch', { id, patch: { title } }),
      newChild: () => newChild(id),
      addImage: () => receiveFiles(null, id, { auto: true }),
      fit: () => mutate('pool.fit', { id }),
      remove: () => onRemovePool?.(id),
      onError: fail,
      onSaveState: () => onSaveState?.(),
    });
    const { header } = heading;
    const content = node('div', 'mdb-pool-content');
    const drop = node('div', 'mdb-empty-drop');
    drop.innerHTML = icon('image-plus');
    drop.append(node('span', 'mdb-empty-sub', t('拖入参考图', 'Drop images here')));
    drop.append(node('span', 'mdb-empty-paste', t('也可以按 Ctrl + V 粘贴', 'or paste with Ctrl + V')));
    if (id === 'root') drop.prepend(boardIntro());
    const cards = node('div', 'mdb-card-layer');
    content.append(drop, cards);
    const tags = makeTags('pool', id);
    const footer = node('div', 'mdb-pool-footer');
    const description = createGroupDescription({ poolId: id, edit: onDescribe, locate: showCard,
      toggle: (id, adopted) => run(() => mutate('annotation.patch', { id, patch: { adopted } })) });
    const decisions = node('div', 'mdb-group-decisions');
    decisions.append(node('div', 'mdb-pool-tag-heading', t('本组取舍', 'Group choices')), tags.el);
    footer.append(description.el, decisions);
    const resize = button('mdb-pool-resize', t('调整参考组大小', 'Resize group'));
    el.append(paper, header, content, footer, resize);
    poolLayer.append(el);
    return { el, heading, header, drop, cards, tags, description, footer };
  }
  function makeCard(id) {
    const el = node('article', 'mdb-card');
    el.dataset.cardId = id;
    el.tabIndex = 0;
    const photo = node('div', 'mdb-card-photo');
    const mount = node('div', 'mdb-card-mount');
    const img = node('img');
    img.draggable = false; img.decoding = 'async';
    const resize = button('mdb-card-resize', t('按原比例调整图片大小', 'Resize image proportionally'));
    const more = button('mdb-card-menu', t('图片选项', 'Image options'), 'dots');
    photo.append(img, resize);
    mount.append(photo);
    const caption = node('div', 'mdb-card-caption');
    const number = node('span', 'mdb-card-number');
    const name = node('span', 'mdb-card-name');
    const nameText = node('span');
    name.append(nameText);
    const notesButton = button('mdb-caption-action', t('写备注', 'Add note'));
    notesButton.textContent = t('备注', 'Notes');
    notesButton.addEventListener('click', () => edit('card', id, 'notes', notesButton));
    caption.append(number, name, notesButton, more);
    const tags = makeTags('card', id);
    const meta = node('div', 'mdb-card-meta');
    caption.prepend(tags.handle);
    el.append(mount, caption, meta, tags.el);
    tags.bindCard(el, caption);
    el.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); onCardMenu?.(id, e.clientX, e.clientY); });
    more.addEventListener('click', e => { e.stopPropagation(); const b = more.getBoundingClientRect(); onCardMenu?.(id, b.right, b.bottom); });
    el.addEventListener('keydown', e => {
      if (e.target !== el || e.key !== 'Enter') return;
      e.preventDefault();
      select('card', id);
    });
    return { el, photo, img, number, name, nameText, tags, meta, metaKey: null };
  }
  function drawMeta(c, v) {
    const clues = cardObservationTags(c);
    const key = JSON.stringify([c.notes, clues]);
    if (v.metaKey === key) return;
    v.metaKey = key;
    v.meta.replaceChildren();
    const notes = c.notes || [];
    for (const note of notes) {
      const line = button('mdb-note' + (note.adopted ? ' is-adopted' : ''),
        (note.adopted ? t('编辑生成时采用的备注：', 'Edit a note used in the brief: ') : t('编辑备注：', 'Edit note: ')) + note.text);
      line.addEventListener('click', e => edit('card', c.id, 'notes', line, e));
      if (note.adopted) line.append(svgIcon('adopted'));
      line.append(node('span', '', note.text));
      v.meta.append(line);
    }
    for (const tag of clues) {
      const line = button('mdb-note mdb-note-clue', t('查看图片备注「' + tag + '」', 'View note “' + tag + '”'));
      line.textContent = t('待讨论 · ', 'Discuss · ') + tag;
      line.addEventListener('click', e => edit('card', c.id, 'notes', line, e));
      v.meta.append(line);
    }
    v.meta.hidden = !notes.length && !clues.length;
  }
  function drawLines(pools = new Map(shown().pools.map(pool => [pool.id, pool])), colors) {
    const frag = document.createDocumentFragment();
    const sheets = Array.from(pools.values());
    const selectedGroups = new Set((gesture?.marqueeItems || selection()).filter(s => s.kind === 'pool').map(s => s.id));
    let draft;
    if (gesture?.kind === 'child' && gesture.moved && gesture.pointer) {
      const parent = pools.get(gesture.id);
      if (parent) {
        draft = { ...childAt(gesture.pointer, parent, DEFAULT_POOL), id: gesture.childId, parentId: parent.id };
        sheets.push(draft);
        colors = groupColors(new Map(pools).set(draft.id, draft));
        frag.append(svgElement('rect', { class: 'mdb-draft-frame', 'data-tone': colors.get(draft.id).tone,
          x: draft.x, y: draft.y, width: draft.w, height: draft.h }));
      }
    }
    colors ??= groupColors(pools);
    for (const route of connectionRoutes(sheets)) {
      const drafting = route.childId === draft?.id;
      const active = selectedGroups.has(route.parentId) || selectedGroups.has(route.childId);
      const { tone } = colors.get(route.childId);
      const group = svgElement('g', { class: active ? 'mdb-wire is-active' : 'mdb-wire', 'data-tone': tone });
      if (drafting) group.classList.add('is-draft');
      group.append(svgElement('path', { class: drafting ? 'mdb-connector mdb-connector-draft' : 'mdb-connector', d: route.d }));
      for (const point of [route.start, route.end]) {
        group.append(svgElement('circle', { class: 'mdb-wire-end', cx: point.x, cy: point.y, r: 2.5 }));
      }
      frag.append(group);
    }
    wires.replaceChildren(frag);
  }
  function draw() {
    const doc = shown();
    if (!doc) return;
    renderQueued = false;
    const active = gesture?.marqueeItems || selection();
    // Reveal a buried card only while inspecting it. Never reorder the saved collage.
    if (located && (active.length !== 1 || !selected(active, 'card', located.id) ||
      cardById(located.id)?.z !== located.z)) located = null;
    const currentPools = new Map(doc.pools.map(p => [p.id, p]));
    const colors = groupColors(currentPools);
    const currentCards = new Set(doc.cards.map(c => c.id));
    for (const [id, v] of cardViews) if (!currentCards.has(id)) { v.tags.destroy(); v.el.remove(); cardViews.delete(id); }
    for (const [id, v] of poolViews) if (!currentPools.has(id)) {
      v.heading.dispose(); v.el.remove(); poolViews.delete(id);
    }
    const counts = new Map();
    for (const c of doc.cards) counts.set(c.poolId, (counts.get(c.poolId) ?? 0) + 1);
    const refs = annotationLabels(doc.cards, doc.pools, labels);
    for (const p of doc.pools) {
      if (!poolViews.has(p.id)) poolViews.set(p.id, makePool(p.id));
      const v = poolViews.get(p.id);
      place(v.el, p.x, p.y); size(v.el, p.w, p.h);
      v.el.classList.toggle('is-selected', selected(active, 'pool', p.id));
      v.el.classList.toggle('is-located', !!located && cardById(located.id)?.poolId === p.id);
      const { level, tone } = colors.get(p.id);
      v.el.dataset.level = level;
      v.el.dataset.tone = tone;
      v.el.classList.toggle('is-drop', highlightedPool === p.id);
      const notes = notesForGroup(doc, p.id);
      const layout = poolFooterLayout(p, p.w, notes, doc.vocabulary);
      v.heading.update(p.title, counts.get(p.id) ?? 0, notes.length);
      v.tags.update(p, layout.tags);
      v.description.update(notes, refs, layout.noteHeight);
      v.footer.style.gridTemplateColumns = layout.split ? layout.description + 'px ' + layout.tags + 'px' : layout.tags + 'px';
      v.footer.style.gap = layout.gap + 'px';
      v.el.style.setProperty('--pool-footer', layout.height + 'px');
      v.el.setAttribute('aria-label', t('参考组 ', 'Group ') + (p.title || t('未命名组', 'Untitled group')));
      v.drop.hidden = counts.has(p.id);
      v.drop.classList.toggle('is-first-group', p.id === 'root' && doc.pools.length === 1 && !doc.cards.length && !notes.length && !p.title);
    }
    const assets = new Map(doc.assets.map(asset => [asset.id, asset]));
    for (const c of doc.cards) {
      const pool = poolViews.get(c.poolId);
      const asset = assets.get(c.assetId);
      if (!pool || !asset) continue;
      if (!cardViews.has(c.id)) cardViews.set(c.id, makeCard(c.id));
      const v = cardViews.get(c.id);
      if (v.el.parentNode !== pool.cards) pool.cards.append(v.el);
      place(v.el, cardFrameLeft(c), c.y);
      v.el.style.width = cardFrameWidth(c) + 'px';
      size(v.photo, c.w, c.h);
      v.el.classList.toggle('is-large', Math.max(c.w, c.h) > 500);
      v.el.style.zIndex = String(c.z || 0);
      v.el.classList.toggle('is-located', located?.id === c.id);
      if (v.el.dataset.original !== c.assetId) v.el.dataset.original = c.assetId;
      if (v.img.getAttribute('src') !== asset.url) v.img.src = asset.url;
      const number = labels.get(c.assetId);
      const caption = captionFor(asset.name || '', number) || number;
      v.img.alt = caption;
      if (v.number.textContent !== number) v.number.textContent = number;
      v.name.hidden = caption === number;
      if (!v.name.hidden && v.nameText.textContent !== caption) v.nameText.textContent = caption;
      const fullTitle = asset.name || caption;
      if (v.photo.title !== fullTitle) v.name.title = v.photo.title = fullTitle;
      v.el.setAttribute('aria-label', t('参考图 ', 'Reference ') + caption);
      v.el.classList.toggle('is-selected', selected(active, 'card', c.id));
      v.tags.update(c);
      v.meta.style.height = noteHeight(c) + 'px';
      drawMeta(c, v);
    }
    drawLines(currentPools, colors);
  }
  function render(next) {
    if (!next || (board && next.revision < board.revision)) return;
    board = layoutForDisplay(next);
    labels = referenceLabels(next.cards);
    initView();
    if (gesture) { renderQueued = true; return; }
    draw();
  }
  function setDropHighlight(id) {
    if (highlightedPool === id) return;
    poolViews.get(highlightedPool)?.el.classList.remove('is-drop');
    highlightedPool = id;
    poolViews.get(id)?.el.classList.add('is-drop');
  }
  function localInPool(p, point) {
    return { x: rounded(point.x - p.x), y: rounded(point.y - p.y - HEADER) };
  }
  function resetView() {
    if (board) adoptView(defaultCamera());
  }

  function visualChanges(original, poolChanges, cardChanges) {
    const fitIds = new Set(poolChanges.keys());
    let cards = original.cards.map((card) => {
      const change = cardChanges.get(card.id);
      if (!change) return card;
      const result = { ...card, ...change };
      fitIds.add(card.poolId);
      fitIds.add(result.poolId);
      return result;
    });
    const normalizedCards = new Map();
    const pools = original.pools.map((pool) => {
      if (!fitIds.has(pool.id)) return pool;
      const resized = fitPool(
        { ...pool, ...poolChanges.get(pool.id) },
        cards.filter((c) => c.poolId === pool.id), notesForGroup(original, pool.id), original.vocabulary
      );
      for (const card of resized.cards) normalizedCards.set(card.id, card);
      return resized.pool;
    });
    cards = cards.map((card) => normalizedCards.get(card.id) || card);
    return { ...original, pools, cards };
  }

  function poolTranslation(pool, dx, dy) {
    const change = { x: rounded(pool.x + dx), y: rounded(pool.y + dy) };
    if (pool.base) change.base = { ...pool.base, x: pool.base.x + dx, y: pool.base.y + dy };
    return change;
  }

  function previewMove(g, dx, dy) {
    const poolChanges = new Map(),
      cardChanges = new Map();
    const pools = new Set(g.items.filter((s) => s.kind === 'pool').map((s) => s.id));
    const cards = new Set(g.items.filter((s) => s.kind === 'card').map((s) => s.id));
    for (const pool of g.doc.pools)
      if (pools.has(pool.id)) {
        poolChanges.set(pool.id, poolTranslation(pool, dx, dy));
      }
    for (const card of g.doc.cards)
      if (cards.has(card.id) && !pools.has(card.poolId)) {
        cardChanges.set(card.id, { x: rounded(card.x + dx), y: rounded(card.y + dy) });
      }
    return visualChanges(g.doc, poolChanges, cardChanges);
  }

  function marqueeItems(g, point) {
    const x = Math.min(g.abs.x, point.x),
      right = Math.max(g.abs.x, point.x);
    const y = Math.min(g.abs.y, point.y),
      bottom = Math.max(g.abs.y, point.y);
    place(marquee, x, y);
    size(marquee, right - x, bottom - y);
    marquee.hidden = false;
    const picked = [];
    const includedPools = new Set();
    const pools = new Map(g.doc.pools.map((p) => [p.id, p]));
    if (!g.poolId) {
      for (const p of pools.values()) {
        if (p.x >= x && p.x + p.w <= right && p.y >= y && p.y + HEADER <= bottom) {
          picked.push({ kind: 'pool', id: p.id });
          includedPools.add(p.id);
        }
      }
    }
    for (const c of g.doc.cards) {
      if (includedPools.has(c.poolId) || (g.poolId && g.poolId !== c.poolId)) continue;
      const p = pools.get(c.poolId);
      if (!p) continue;
      const left = p.x + cardFrameLeft(c),
        top = p.y + HEADER + c.y;
      const h = c.h + cardFooterHeight(c);
      if (left <= right && left + cardFrameWidth(c) >= x && top <= bottom && top + h >= y)
        picked.push({ kind: 'card', id: c.id });
    }
    if (!g.additive) return picked;
    return [...g.previous, ...picked.filter((s) => !selected(g.previous, s.kind, s.id))];
  }

  function start(e) {
    if (!board || gesture || ![0, 1].includes(e.button)) return;
    const target = e.target.closest ? e.target : e.target.parentElement;
    const pool = poolById(target.closest('.mdb-pool')?.dataset.poolId);
    const card = cardById(target.closest('.mdb-card')?.dataset.cardId);
    const previous = selection(),
      additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const g = {
      pointerId: e.pointerId,
      downX: e.clientX,
      downY: e.clientY,
      moved: false,
      abs: worldAt(e.clientX, e.clientY),
      doc: shown(),
      previous,
      additive,
      poolId: pool?.id,
    };
    if (e.button === 1) {
      g.kind = 'pan';
      g.base = { ...camera };
    } else if (target.closest('.mdb-child-handle')) {
      g.kind = 'child';
      g.id = pool.id;
      g.childId = newId();
    } else if (target.closest('.mdb-pool-resize')) {
      g.kind = 'pool-size';
      g.base = pool;
    } else if (target.closest('.mdb-card-resize')) {
      g.kind = 'card-size';
      g.base = card;
    } else if (target.closest('button,input,textarea,.mdb-card-tags,.mdb-description') &&
      !(target.matches('.mdb-pool-title') && (target !== document.activeElement || additive))) return;
    else if (card || target.closest('.mdb-pool-header')) {
      const item = { kind: card ? 'card' : 'pool', id: card?.id || pool.id };
      g.item = item;
      if (target.matches('.mdb-pool-title') && !additive) g.nameField = target;
      g.base = card || pool;
      const wasSelected = selected(previous, item.kind, item.id);
      g.items = wasSelected ? previous : additive ? [...previous, item] : [item];
      g.kind = item.kind === 'card' && g.items.length === 1 ? 'card-move' : 'items-move';
    } else g.kind = 'marquee';
    gesture = g;
    viewport.focus({ preventScroll: true });
    g.capture = viewport;
    g.capture.setPointerCapture(e.pointerId);
    if (g.kind === 'pan') viewport.classList.add('is-panning');
    e.preventDefault();
  }
  function update(e) {
    const g = gesture;
    if (!g || e.pointerId !== g.pointerId) return;
    const sx = e.clientX - g.downX,
      sy = e.clientY - g.downY;
    if (!g.moved && Math.hypot(sx, sy) < 3) return;
    g.moved = true;
    followsInitialCenter = false;
    if (g.kind === 'pan') {
      camera = { x: g.base.x + sx, y: g.base.y + sy, zoom: g.base.zoom };
      reportCamera();
      return;
    }
    const point = worldAt(e.clientX, e.clientY),
      dx = rounded(point.x - g.abs.x),
      dy = rounded(point.y - g.abs.y);
    g.pointer = point;
    if (g.kind === 'marquee') {
      g.marqueeItems = marqueeItems(g, point);
      draw();
      return;
    }
    if (g.kind === 'child') {
      drawLines();
      return;
    }
    const b = g.base;
    if (g.kind === 'items-move') {
      g.previewDoc = previewMove(g, dx, dy);
      g.op = ['items.move', { items: g.items, dx, dy }];
    } else if (g.kind === 'pool-size') {
      const w = Math.max(MIN_POOL.w, Math.round(b.w + dx)),
        h = Math.max(MIN_POOL.h, Math.round(b.h + dy));
      const change = { w, h, base: { x: b.x, y: b.y, w, h } };
      g.previewDoc = visualChanges(g.doc, new Map([[b.id, change]]), new Map());
      g.op = ['pool.patch', { id: b.id, patch: { w, h } }];
    } else {
      let patch;
      if (g.kind === 'card-size') {
        patch = resizePhotoFromCorner(b, dx, dy);
      } else {
        const src = g.doc.pools.find((p) => p.id === b.poolId);
        // Hit-test the pre-gesture geometry; an expanding source pool must not mask a destination.
        const dest =
          g.doc.pools.findLast(
            (p) =>
              p.id !== src.id &&
              point.x >= p.x &&
              point.x <= p.x + p.w &&
              point.y >= p.y &&
              point.y <= p.y + p.h
          ) || src;
        patch = { x: rounded(src.x + b.x + dx - dest.x), y: rounded(src.y + b.y + dy - dest.y) };
        if (dest.id !== src.id) {
          patch.poolId = dest.id;
          patch.z = Math.max(0, ...g.doc.cards.filter((c) => c.poolId === dest.id).map((c) => c.z)) + 1;
        }
        setDropHighlight(dest.id !== src.id ? dest.id : null);
      }
      g.previewDoc = visualChanges(g.doc, new Map(), new Map([[b.id, patch]]));
      g.op = ['card.patch', { id: b.id, patch }];
    }
    draw();
  }

  function end(e, cancelled = false) {
    const g = gesture;
    if (!g || (e && e.pointerId !== g.pointerId)) return;
    gesture = null;
    if (g.capture.hasPointerCapture(g.pointerId)) g.capture.releasePointerCapture(g.pointerId);
    viewport.classList.remove('is-panning');
    marquee.hidden = true;
    setDropHighlight(null);
    if (cancelled) {
      if (g.kind === 'pan') {
        camera = g.base;
        reportCamera();
      }
      draw();
      return;
    }
    if (g.kind === 'pan') {
      if (g.moved) commitCamera();
      if (renderQueued) draw();
      return;
    }
    if (g.kind === 'child') {
      draw();
      run(() => newChild(g.id, g.moved ? g.pointer : null, g.childId));
      return;
    }
    if (g.kind === 'marquee') {
      if (g.moved) selectItems(g.marqueeItems || []);
      else if (!g.additive) selectItems(g.poolId ? [{ kind: 'pool', id: g.poolId }] : []);
      else draw();
      return;
    }
    if (g.moved && g.op) {
      const job = { doc: g.previewDoc };
      pendingPreview = job;
      run(async () => {
        try {
          await mutate(...g.op);
        } finally {
          if (pendingPreview === job) pendingPreview = null;
          if (!gesture) draw();
        }
      });
      if (g.items) selectItems(g.items);
      else select(g.kind === 'pool-size' ? 'pool' : 'card', g.base.id);
    } else if (g.item) {
      if (g.additive && selected(g.previous, g.item.kind, g.item.id))
        selectItems(g.previous.filter((s) => s.id !== g.item.id));
      else selectItems(g.additive ? g.items : [g.item]);
      if (g.nameField) {
        g.nameField.focus({ preventScroll: true });
        g.nameField.select();
      }
    } else select(g.kind === 'pool-size' ? 'pool' : 'card', g.base.id);
  }
  viewport.addEventListener('pointerdown', start, opts);
  viewport.addEventListener('pointermove', update, opts);
  viewport.addEventListener('pointerup', e => end(e), opts);
  viewport.addEventListener('pointercancel', e => end(e, true), opts);
  viewport.addEventListener('lostpointercapture', e => {
    if (gesture?.pointerId === e.pointerId && gesture.capture === e.target) end(e, true);
  }, opts);
  viewport.addEventListener('auxclick', e => { if (e.button === 1) e.preventDefault(); }, opts);
  window.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.target.closest?.('input,textarea,dialog,[contenteditable=true]') ||
      document.querySelector('dialog[open], #object-editor:not([hidden])')) return;
    if (gesture) end(null, true);
    else if (selection().length) selectItems([]);
  }, opts);
  viewport.addEventListener('wheel', e => {
    if (!board || gesture) return;
    const text = e.target.closest('.mdb-card-meta,.mdb-card-name,.group-note-refs,.group-note-list');
    if (text?.matches('.group-note-refs') && !e.ctrlKey && text.scrollWidth > text.clientWidth) {
      e.preventDefault();
      text.scrollLeft += e.deltaX || e.deltaY;
      return;
    }
    const scroll = text?.closest('.group-note-list') ?? text;
    if (scroll && !e.ctrlKey && scroll.scrollHeight > scroll.clientHeight) return;
    e.preventDefault();
    const units = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? Math.max(100, viewport.clientHeight) : 1;
    if (e.shiftKey || Math.abs(e.deltaX) > 1 && !e.ctrlKey) {
      adoptView({ ...camera, x: camera.x - (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * units, y: camera.y - (e.shiftKey ? 0 : e.deltaY * units) });
    } else zoomBy(Math.exp(-e.deltaY * units * .002), e.clientX, e.clientY);
  }, { ...opts, passive: false });
  viewport.addEventListener('keydown', e => {
    if (e.target !== viewport) return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1.2); }
    if (e.key === '-') { e.preventDefault(); zoomBy(1 / 1.2); }
    if (e.key.toLowerCase() === 'f') { e.preventDefault(); fit(); }
    const d = { ArrowUp: [0, 48], ArrowDown: [0, -48], ArrowLeft: [48, 0], ArrowRight: [-48, 0] }[e.key];
    if (d) { e.preventDefault(); adoptView({ ...camera, x: camera.x + d[0], y: camera.y + d[1] }); }
  }, opts);
  viewport.addEventListener('dragover', e => {
    const id = e.target.closest('.mdb-pool')?.dataset.poolId;
    setDropHighlight(acceptImageDrop(e) ? id || null : null);
  }, opts);
  viewport.addEventListener('dragleave', e => { if (!viewport.contains(e.relatedTarget)) setDropHighlight(null); }, opts);
  viewport.addEventListener('drop', e => {
    e.preventDefault();
    setDropHighlight(null);
    if (!board || !e.dataTransfer) return;
    const p = poolById(e.target.closest('.mdb-pool')?.dataset.poolId);
    const at = worldAt(e.clientX, e.clientY);
    const point = p ? localInPool(p, at) : { worldX: rounded(at.x), worldY: rounded(at.y), parentId: getDropTarget().poolId };
    if (p) lastDrop = { poolId: p.id, point };
    receiveFiles(e.dataTransfer, p?.id || null, point);
  }, opts);
  const observer = new ResizeObserver(() => {
    if (!hasView) initView();
    else if (followsInitialCenter && !gesture) recenterInitial();
    else onView?.({ ...camera });
  });
  observer.observe(viewport);
  function flushGroupNames() {
    return Promise.all([...poolViews.values()].map(view => view.heading.flush()));
  }
  window.addEventListener('pagehide', () => {
    for (const [id, view] of poolViews) {
      if (view.heading.draft === undefined) continue;
      saveOnExit({ type: 'pool.patch', id, patch: { title: view.heading.draft } }, browser);
    }
  }, opts);
  return { render, zoomBy, fit, resetView, recenterInitial, centerOn, showCard, showGroup, showDescription, togglePrint, newChild, getDropTarget, pointForPool, getAnchor, flushCamera, flushGroupNames,
    get selectedItems() { return selection(); },
    get dragging() { return Boolean(gesture); },
    get namesDirty() { return [...poolViews.values()].some(view => view.heading.draft !== undefined); },
    get nameSaveFailed() { return [...poolViews.values()].some(view => view.heading.failed); },
    destroy() {
      for (const view of poolViews.values()) view.heading.dispose();
      for (const view of cardViews.values()) view.tags.destroy();
      listeners.abort(); observer.disconnect(); clearTimeout(viewTimer);
    } };
}
