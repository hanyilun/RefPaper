import { t } from './i18n.js';
import { aspectGuide, aspectLabel, resolveAspectInput } from './lenses.js';
import { cardFrameWidth, cardMarkLayout, poolTagPanelWidth, tagPanelLayout, tagPanelMetrics } from './pool-layout.mjs';
import { icon } from './icons.js';

const modeText = { clear: t('未指定', 'Unset'), take: t('借用', 'Take'), avoid: t('避开', 'Avoid') };
const nextAction = { clear: t('点击借用', 'Click to take'), take: t('再点避开', 'Click to avoid'), avoid: t('再点清除取舍', 'Click to clear') };
const svgNamespace = 'http://www.w3.org/2000/svg';

function updateMark(chip, mode) {
  if (chip.dataset.mode === mode) return;
  const changed = chip.hasAttribute('data-mode');
  chip.dataset.mode = mode;
  chip.querySelector('svg')?.remove();
  if (mode !== 'take' && mode !== 'avoid') return;
  const mark = document.createElementNS(svgNamespace, 'svg');
  mark.setAttribute('class', 'decision-ink');
  mark.setAttribute('aria-hidden', 'true');
  mark.setAttribute('focusable', 'false');
  const stroke = document.createElementNS(svgNamespace, 'use');
  stroke.setAttribute('href', './decision-ink.svg#' + mode);
  mark.append(stroke);
  chip.firstElementChild.append(mark);
  if (changed && window.matchMedia('(prefers-reduced-motion: no-preference)').matches) {
    stroke.animate([
      { strokeDasharray: '1', strokeDashoffset: '1' },
      { strokeDasharray: '1', strokeDashoffset: '0' },
    ], { duration: 240, easing: 'ease-out' });
  }
}

function button(className, text) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.append(document.createTextNode(text));
  return element;
}

function toolButton(className, symbol, label) {
  const element = button(className, label);
  element.title = label;
  element.setAttribute('aria-label', label);
  element.insertAdjacentHTML('afterbegin', icon(symbol));
  return element;
}

// Keep each button in place as the board syncs so a keyboard user retains focus.
function syncAspectButtons(list, values, render) {
  const existing = new Map();
  for (const child of list.children) existing.set(child.dataset.aspect, child);
  for (const [index, value] of values.entries()) {
    let btn = existing.get(value);
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mdb-aspect-chip';
      btn.dataset.aspect = value;
      const word = document.createElement('span');
      word.className = 'mdb-aspect-word';
      word.textContent = aspectLabel(value);
      btn.append(word);
    }
    if (list.children[index] !== btn) list.insertBefore(btn, list.children[index] ?? null);
    render(btn, value);
    existing.delete(value);
  }
  for (const btn of existing.values()) btn.remove();
}

export function readAspectInput(item, input) {
  const name = input.value.trim();
  const suggestion = Array.from(input.list?.options ?? []).find(option => option.value === name);
  return suggestion?.dataset.aspect ?? resolveAspectInput(item, name);
}

function syncChoices(list, aspects, decisions, contexts) {
  const own = new Map((decisions ?? []).map(entry => [entry.aspect, entry]));
  syncAspectButtons(list, aspects, (chip, aspect) => {
    const decision = own.get(aspect);
    const mode = decision?.mode ?? 'clear';
    updateMark(chip, mode);
    const label = [aspectLabel(aspect), modeText[mode], nextAction[mode]].join(t('，', ', '));
    chip.setAttribute('aria-label', label);
    const description = [decision?.detail, aspectGuide(aspect, contexts)?.instruction].filter(Boolean).join('\n');
    chip.title = description ? label + '\n' + description : label;
    if (description) chip.setAttribute('aria-description', description);
    else chip.removeAttribute('aria-description');
  });
}

function bindChoices(list, { kind, id, mutate, onSelect, onError }) {
  list.addEventListener('click', event => {
    const chip = event.target.closest('.mdb-aspect-chip');
    if (!chip) return;
    onSelect?.(kind, id);
    mutate('decision.cycle', { kind, id, aspect: chip.dataset.aspect }).catch(onError);
  });
}

function createTagPanel(options) {
  const { kind, id, onOpenGuide, onAddAspect, getVocabulary } = options;
  const el = document.createElement('div');
  el.className = 'mdb-card-tags';
  const m = tagPanelMetrics;
  el.style.maxWidth = m.maxWidth + 'px';
  el.style.padding = `${m.top}px ${m.inset}px ${m.bottom}px`;
  el.style.gap = `${m.toolsGap}px ${m.columnGap}px`;
  el.style.setProperty('--tools-height', m.toolsHeight + 'px');
  el.setAttribute('role', 'group');
  const isGroup = kind === 'pool';
  el.setAttribute('aria-label', isGroup ? t('参考组标签', 'Group tags') : t('图片参考方向', 'Image tags'));
  const guide = toolButton('mdb-aspect-guide', 'book', t('AI 读图说明', 'AI guide'));
  guide.setAttribute('aria-haspopup', 'dialog');
  guide.setAttribute('aria-controls', 'object-editor');
  guide.addEventListener('click', () => onOpenGuide(guide));
  const list = document.createElement('div');
  list.className = 'mdb-aspect-list mdb-image-aspects';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', t((isGroup ? '本组' : '这张图') + '的取舍，点击借用，再点避开，第三次清除。',
    (isGroup ? 'Group' : 'Image') + ' tags. Click to cycle through Take, Avoid and Clear.'));
  const add = button('mdb-add-aspect', t('＋ 添加标签', '＋ Add tag'));
  add.setAttribute('aria-haspopup', 'dialog');
  add.title = isGroup ? t('从词库选一个词或自定义，仅添加到本组', 'Choose or create a tag for this group only') : t('从词库选一个词或自定义，仅添加到本图', 'Choose or create a tag for this image only');
  add.addEventListener('click', () => onAddAspect(kind, id));
  const actions = document.createElement('div');
  actions.className = 'mdb-tag-actions';
  actions.append(add, guide);
  // The legend belongs only to the floating drawer. Group sheets keep their measured footer.
  if (!isGroup) el.append(document.getElementById('tag-key').content.cloneNode(true));
  el.append(list, actions);
  bindChoices(list, options);

  let lastContent, lastWidth, lastLayout;
  function update(item, width = poolTagPanelWidth(item.w)) {
    const tags = isGroup ? (item.referenceTags ?? {}) : item;
    const vocabulary = getVocabulary();
    const content = JSON.stringify([tags.customAspects, tags.decisions, vocabulary]);
    if (content === lastContent && width === lastWidth) return;
    const layout = tagPanelLayout(tags, width, vocabulary);
    const key = JSON.stringify(layout.columns);
    if (key !== lastLayout) {
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset.aspect : null;
      list.style.gridTemplateColumns = 'repeat(' + layout.columns.length + ', minmax(0, 1fr))';
      list.style.columnGap = layout.gap + 'px';
      list.style.setProperty('--aspect-label-width', layout.label + 'px');
      list.style.setProperty('--aspect-gap', layout.space + 'px');
      list.style.setProperty('--aspect-line', (m.rowHeight + m.rowGap) + 'px');
      list.replaceChildren(...layout.columns.map(groups => {
        const column = document.createElement('div');
        for (const group of groups) {
          const section = document.createElement('div');
          section.className = 'mdb-word-section';
          section.setAttribute('role', 'group');
          section.setAttribute('aria-label', group.name);
          const name = document.createElement('span');
          name.className = 'mdb-word-category';
          name.textContent = group.short;
          name.title = group.name;
          section.append(name);
          for (const line of group.lines) {
            const row = document.createElement('div');
            row.className = 'mdb-word-row';
            syncChoices(row, line.map(word => word.aspect), tags.decisions, vocabulary?.contexts);
            line.forEach(({ length }, i) => { row.children[i].style.width = length + 'px'; });
            section.append(row);
          }
          column.append(section);
        }
        if (!groups.length) column.textContent = t('暂无标签，可从词库添加', 'Add a tag from the index');
        return column;
      }));
      if (focused) ([...list.querySelectorAll('button')].find(b => b.dataset.aspect === focused) ?? add).focus({preventScroll:true});
      lastLayout = key;
    } else if (content !== lastContent) {
      for (const row of list.querySelectorAll('.mdb-word-row')) {
        syncChoices(row, Array.from(row.children, chip => chip.dataset.aspect), tags.decisions, vocabulary?.contexts);
      }
    }
    const legendHeight = isGroup ? 0 : m.toolsHeight + m.toolsGap;
    el.style.height = (layout.height + legendHeight) + 'px';
    lastContent = content;
    lastWidth = width;
  }
  return { el, update };
}

let activeDrawer;
export function closeTagDrawer() {
  activeDrawer?.close();
}

// Keep the paper out of the scaled, clipped group. Use the width on screen
// and leave the controls at reading size even on a zoomed-out contact sheet.
function placeDrawer(panel, card, caption, item, pointer) {
  const frame = card.getBoundingClientRect();
  const edge = caption.getBoundingClientRect();
  const view = card.closest('.mdb-viewport').getBoundingClientRect();
  const left = view.width >= 250 ? view.left : 0;
  const width = Math.min(Math.max(302, frame.width), tagPanelMetrics.maxWidth, innerWidth - left - 8);
  const offset = frame.width <= width ? (frame.width - width) / 2 :
    Math.min(frame.width - width, Math.max(0, (pointer?.x ?? frame.left) - frame.left - width / 2));
  const x = Math.min(Math.max(left + 4, frame.left + offset), innerWidth - width - 4);
  panel.update(item, width);
  const { el } = panel;
  const height = parseFloat(el.style.height);
  const sideX = frame.right + width <= view.right - 4 ? frame.right :
    frame.left - width >= left + 4 ? frame.left - width : null;
  const { side, up, anchor, maxHeight } = drawerVertical(view, frame, edge.top, height, sideX !== null, pointer?.y);
  el.classList.toggle('opens-up', up);
  Object.assign(el.style, {
    width: width + 'px', left: (side ? sideX : x) + 'px',
    top: up ? 'auto' : anchor + 'px',
    bottom: up ? innerHeight - anchor + 'px' : 'auto',
    maxHeight: maxHeight + 'px',
  });
  return width;
}

// Prefer an outside edge. A zoomed-in photograph can extend past every
// edge of the window, so the last resort is the room above/below the mouse.
export function drawerVertical(view, frame, captionTop, height, canUseSide, mouseY) {
  const top = view.top + 4, bottom = view.bottom - 4;
  const min = Math.min(height, 190);
  const below = bottom - frame.bottom;
  if (below >= min) return { anchor:frame.bottom, maxHeight:below };
  if (canUseSide) {
    const y = (mouseY ?? captionTop) - height / 2;
    return { side:true, anchor:Math.max(top, Math.min(y, bottom - height)), maxHeight:bottom - top };
  }
  const above = mouseY == null ? captionTop : Math.min(captionTop, mouseY - 3);
  const upper = Math.min(frame.top, above);
  if (upper - top >= min) return { up:true, anchor:upper, maxHeight:upper - top };
  const lower = mouseY == null ? frame.bottom : Math.min(frame.bottom, mouseY + 3);
  return above - top >= min || above - top > bottom - lower
    ? { up:true, anchor:above, maxHeight:above - top }
    : { anchor:lower, maxHeight:bottom - lower };
}

export function createCardTags(options) {
  if (options.kind === 'pool') return createTagPanel(options);
  const el = document.createElement('div');
  el.className = 'mdb-card-tags mdb-card-marks';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', t('本图取舍', 'Image choices'));
  const m = tagPanelMetrics;
  el.style.maxWidth = m.maxWidth + 'px';
  el.style.paddingInline = m.inset + 'px';
  el.style.gridAutoRows = m.rowHeight + 'px';
  el.style.gap = `${m.rowGap}px ${m.columnGap}px`;
  bindChoices(el, options);
  const handle = toolButton('mdb-tag-handle', 'down', t('标签', 'Tags'));
  handle.setAttribute('aria-expanded', 'false');
  handle.title = t('本图标签 · 点击借用，再点避开，第三次清除', 'Image tags · Click to cycle through Take, Avoid and Clear');
  let card, caption, item, lastContent, lastWidth, panel, panelWidth, openTimer, closeTimer, session, preview;
  let pointer, dismissed = false;
  const lifetime = new AbortController();
  const drawer = { close };

  function update(next) {
    item = next;
    // Keep the sheet under the pointer while newly inked marks change the
    // height of the folded print beneath it.
    if (session) panel.update(item, panelWidth);
    const contexts = options.getVocabulary()?.contexts;
    const content = JSON.stringify([item.decisions, contexts]);
    const width = cardFrameWidth(item);
    if (content === lastContent && width === lastWidth) return;
    const { aspects, columns, spans, height } = cardMarkLayout(item);
    if (content !== lastContent) {
      const focused = el.contains(document.activeElement);
      syncChoices(el, aspects, item.decisions, contexts);
      if (focused && !el.contains(document.activeElement)) handle.focus({ preventScroll: true });
    }
    el.hidden = !height;
    el.style.height = height + 'px';
    el.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    spans.forEach((span, i) => { el.children[i].style.gridColumnEnd = 'span ' + span; });
    lastWidth = width;
    lastContent = content;
  }

  function cancelHover() {
    clearTimeout(openTimer);
    openTimer = undefined;
    pointer = undefined;
    card?.classList.remove('is-tag-hover');
  }

  function close() {
    cancelHover();
    keepOpen();
    if (!session) return;
    session.abort();
    session = activeDrawer = null;
    handle.setAttribute('aria-expanded', 'false');
    handle.removeAttribute('aria-controls');
    panel.el.remove();
  }

  function leave(event) {
    dismissed = false;
    cancelHover();
    if (!session || event.pointerType === 'touch' || closeTimer !== undefined) return;
    closeTimer = setTimeout(() => {
      closeTimer = undefined;
      if (!panel.el.querySelector('input:focus, :focus-visible')) close();
    }, 155);
  }

  function keepOpen() {
    clearTimeout(closeTimer);
    closeTimer = undefined;
  }

  function onKey(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape' && !event.target.closest('form')) {
      const restore = panel.el.contains(document.activeElement);
      if (restore) handle.focus({ preventScroll: true });
      dismissed = card.matches(':hover');
      close();
      event.preventDefault();
      event.stopPropagation();
    }
    if (event.key !== 'Tab' || !panel.el.contains(event.target)) return;
    // Tab out in the original reading order, not at the end of the document.
    const controls = [...panel.el.querySelectorAll('button:enabled, input')].filter(c => c.offsetWidth);
    if (event.target !== (event.shiftKey ? controls[0] : controls.at(-1))) return;
    event.preventDefault();
    (event.shiftKey ? handle : caption.querySelector('.mdb-caption-action')).focus({ preventScroll: true });
    close();
  }

  function open(fromHover) {
    if (!item || !handle.isConnected || handle.closest('[inert]')) return;
    clearTimeout(openTimer);
    openTimer = undefined;
    closeTagDrawer();
    // Lazily construct the full vocabulary only for prints actually inspected.
    panel ??= createTagPanel({ ...options, onOpenGuide() { close(); options.onOpenGuide(handle); } });
    const paper = panel.el;
    paper.classList.add('mdb-tag-drawer');
    paper.id = 'tag-drawer-' + options.id;
    panelWidth = placeDrawer(panel, card, caption, item, pointer);
    document.body.append(paper);
    handle.setAttribute('aria-controls', paper.id);
    handle.setAttribute('aria-expanded', 'true');
    session = new AbortController();
    preview = fromHover;
    activeDrawer = drawer;
    const { signal } = session;
    const outside = e => {
      if (!handle.contains(e.target) && !paper.contains(e.target)) close();
    };
    for (const type of ['pointerdown', 'focusin', 'wheel', 'contextmenu', 'dragstart']) {
      document.addEventListener(type, outside, { capture: true, signal });
    }
    document.addEventListener('keydown', onKey, { capture: true, signal });
    window.addEventListener('blur', close, { signal });
    window.addEventListener('resize', close, { signal });
    paper.addEventListener('pointerenter', keepOpen, { signal });
    paper.addEventListener('pointerleave', leave, { signal });
    paper.addEventListener('keydown', event => event.stopPropagation(), { signal });
  }

  function bindCard(container, row) {
    card = container;
    caption = row;
    const { signal } = lifetime;
    handle.addEventListener('click', event => {
      // A slow first click can land after the hover delay. Keep that preview
      // in place and only treat a second click as an explicit dismissal.
      if (session && !preview) {
        dismissed = card.matches(':hover');
        return close();
      }
      if (!session) open(false);
      preview = false;
      if (session && event.detail === 0) panel.el.querySelector('button').focus({ preventScroll: true });
    }, { signal });
    card.addEventListener('pointerdown', cancelHover, { signal });
    card.addEventListener('wheel', cancelHover, { signal, passive: true });
    card.addEventListener('pointerenter', keepOpen, { signal });
    card.addEventListener('pointerleave', leave, { signal });
    card.addEventListener('pointercancel', leave, { signal });
    function hover(event) {
      if (event.pointerType === 'touch' || event.buttons) return;
      keepOpen();
      if (session || dismissed) return;
      pointer = {x:event.clientX, y:event.clientY};
      if (openTimer !== undefined) return;
      card.classList.add('is-tag-hover');
      openTimer = setTimeout(() => {
        openTimer = undefined;
        if (!card.matches(':hover') || document.querySelector('dialog[open], #context-menu:not([hidden]), #object-editor:not([hidden])')) {
          cancelHover();
          return;
        }
        open(true);
      }, event.target.closest('.mdb-card-mount') ? 240 : 145);
    }
    // Only physical movement arms the whole card. Zoom and releasing
    // pointer capture can fire pointerover under a stationary mouse.
    card.addEventListener('pointermove', hover, { signal });
  }

  function destroy() {
    close();
    lifetime.abort();
  }
  return { el, update, handle, bindCard, destroy };
}
