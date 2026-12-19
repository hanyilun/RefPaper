import { t } from './i18n.js';
import { contextLabel } from './vocabulary.js';
import { icon } from './icons.js';
import {
  objectAspects, cardObservationTags, aspectLabel, aspectGuide, guideAttribution, inheritedAspects,
  isPreset, vocabularyOf,
} from './lenses.js';
import { readAspectInput } from './card-tags.js';

export const escapeHTML = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

const selectionKey = (items) => JSON.stringify(items.map(({ kind, id }) => [kind, id]).sort());
const selected = (board) => board.selectionItems ?? (board.selection ? [board.selection] : []);

function make(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(action, className, label, symbol) {
  const node = make('button', className);
  node.type = 'button';
  node.dataset.action = action;
  if (symbol) node.innerHTML = icon(symbol);
  if (label) node.append(document.createTextNode(label));
  return node;
}

function removeButton(action, label) {
  const node = button(action, 'oe-icon', '', 'close');
  node.title = label;
  node.setAttribute('aria-label', label);
  return node;
}

const noteFields = `<div class="oe-notes" hidden></div>
  <form class="oe-form oe-note-form"><textarea class="oe-input" name="draft" aria-label="${t('新备注', 'New note')}" placeholder="${t('写下想记住的细节…', 'What do you want to remember?')}" rows="2" maxlength="10000" required></textarea>
  <div class="oe-actions"><label class="oe-check"><input type="checkbox" name="adopted">${t('生成时采用', 'Use in output')}</label>
  <button type="submit" class="oe-save">${t('添加备注', 'Add note')}</button></div></form>`;
const decisionFields = `<p class="oe-inherited oe-context" hidden></p>
  <div class="oe-decisions"></div>
  <form class="oe-form oe-inline"><input class="oe-input" name="draft" aria-label="${t('标签名称', 'Tag name')}" placeholder="${t('输入词库标签或自定义词', 'Find or create a tag')}" maxlength="500" autocomplete="off" list="board-custom-aspects" required>
  <button type="submit" class="oe-save">${t('添加维度', 'Add tag')}</button></form>`;

function decisionRow(aspect, guide, showGuide) {
  const row = make('div', 'oe-decision');
  row.dataset.aspect = aspect;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', aspectLabel(aspect));
  row.innerHTML = `<div class="oe-decision-top"><span class="oe-aspect"></span><div class="oe-choices"></div></div>
    <p class="oe-inherited" hidden></p>
    <details hidden><summary></summary><form class="oe-form oe-detail-form"><textarea class="oe-input" name="detail" rows="2" maxlength="10000" placeholder="${t('你想借用或避开哪些细节？', 'Which details should be used or avoided?')}"></textarea>
    <button type="submit" class="oe-save">${t('保存说明', 'Save details')}</button></form></details>`;
  const name = aspectLabel(aspect);
  const label = row.querySelector('.oe-aspect');
  label.textContent = name;
  if (guide) {
    const toggle = button('toggle-guide', 'oe-aspect oe-guide-toggle', name);
    const panel = make('div', 'oe-guide');
    panel.id = 'oe-guide-' + aspect;
    panel.hidden = !showGuide;
    toggle.setAttribute('aria-controls', panel.id);
    toggle.setAttribute('aria-expanded', String(showGuide));
    toggle.title = t('查看「' + name + '」的 AI 读图说明', 'Reading guide for ' + name);
    const instruction = make('p', 'oe-instruction', guide.instruction);
    instruction.style.whiteSpace = 'pre-line';
    panel.append(instruction);
    const attribution = guideAttribution(guide);
    if (attribution) panel.append(make('p', 'oe-source', attribution));
    label.replaceWith(toggle);
    row.querySelector('.oe-decision-top').after(panel);
  }
  row.querySelector('textarea').setAttribute('aria-label', aspectLabel(aspect) + t('的具体说明', ' details'));
  for (const [mode, label] of [['take', t('借用', 'Take')], ['avoid', t('避开', 'Avoid')], ['clear', t('未指定', 'Clear')]]) {
    const choice = button('decision-set', 'oe-choice', label);
    choice.dataset.mode = mode;
    row.querySelector('.oe-choices').append(choice);
  }
  return row;
}

export function createObjectEditor({ el, mutate, error }) {
  let board, active, frame;
  const find = (selector) => el.querySelector(selector);
  const object = ({ kind, id }) => (kind === 'pool' ? board.pools : board.cards).find(item => item.id === id);
  const ownTags = (item, kind) => kind === 'pool' ? (item.referenceTags ?? {}) : item;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-labelledby', 'oe-title');
  el.tabIndex = -1;

  function close(restoreFocus = false) {
    const anchor = active?.anchor.isConnected ? active.anchor : active?.fallback;
    active = null;
    cancelAnimationFrame(frame);
    observer.disconnect();
    el.hidden = true;
    el.replaceChildren();
    if (restoreFocus && anchor?.isConnected)
      anchor.closest('button,[tabindex]')?.focus({ preventScroll: true });
  }

  function reposition() {
    if (!active || el.hidden) return;
    let anchor = active.anchor;
    // Card summaries and tag chips can be recreated when another client writes a note.
    if (!anchor.isConnected) {
      const label = anchor.getAttribute('aria-label');
      const replacement =
        label &&
        Array.from(active.fallback.querySelectorAll('[aria-label]')).find(
          (control) => control.getAttribute('aria-label') === label
        );
      anchor = replacement || active.fallback;
      if (replacement) active.anchor = replacement;
    }
    if (!anchor?.isConnected) return close();
    if (anchor.getClientRects().length) active.rect = anchor.getBoundingClientRect();
    const rect = active.rect ?? anchor.getBoundingClientRect();
    const panel = el.getBoundingClientRect();
    const gap = 7,
      margin = 8;
    const below = innerHeight - rect.bottom - margin;
    const above = rect.top - margin;
    const top =
      below >= panel.height + gap || below >= above ? rect.bottom + gap : rect.top - panel.height - gap;
    el.style.left =
      Math.round(Math.max(margin, Math.min(rect.left, innerWidth - panel.width - margin))) + 'px';
    el.style.top =
      Math.round(Math.max(margin, Math.min(top, innerHeight - panel.height - margin))) + 'px';
  }
  function schedulePosition() {
    if (!active) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reposition);
  }
  const observer = new ResizeObserver(schedulePosition);
  window.addEventListener('resize', schedulePosition);
  window.addEventListener('scroll', schedulePosition, true);

  function refreshNotes() {
    const list = find('.oe-notes');
    const card = object(active);
    const notes = [
      ...card.notes.map(note => ({ ...note, key: note.id })),
      ...cardObservationTags(card).map(tag => ({ key: 'clue:' + tag, tag, text: tag, adopted: false })),
    ];
    const model = JSON.stringify(notes);
    if (model === active.model) return;
    active.model = model;
    const rows = new Map(Array.from(list.children, node => [node.dataset.key, node]));
    for (const note of notes) {
      let row = rows.get(note.key);
      if (!row) {
        row = make('div', 'oe-note');
        row.dataset.key = note.key;
        if (note.tag) row.dataset.tag = note.tag;
        else row.dataset.note = note.id;
        row.innerHTML =
          '<p></p><div class="oe-actions"><label class="oe-check"><input type="checkbox" data-action="adopt-note">' + t('生成时采用', 'Use in output') + '</label></div>';
        row.lastElementChild.append(removeButton('remove-note', t('移除这条备注', 'Remove note')));
        list.append(row);
      }
      row.querySelector('p').textContent = note.text;
      row.querySelector('input').checked = note.adopted;
      rows.delete(note.key);
    }
    for (const node of rows.values()) node.remove();
    list.hidden = notes.length === 0;
  }

  function refreshDecisions() {
    const item = object(active);
    const tags = ownTags(item, active.kind);
    const records = new Map((tags.decisions ?? []).map(record => [record.aspect, record]));
    const inherited = inheritedAspects(board.pools, active.kind === 'pool' ? item.parentId : item.poolId);
    const vocabulary = vocabularyOf(board);
    const context = find('.oe-context');
    context.hidden = !vocabulary.contexts.length;
    context.textContent = t('创作语境　', 'Context · ') + vocabulary.contexts.map(contextLabel).join(t('、', ', '));
    const aspects = new Set([...objectAspects(tags, vocabulary), ...inherited.keys(), ...active.extra]);
    const list = find('.oe-decisions');
    list.hidden = !aspects.size;
    const rows = new Map(Array.from(list.children, row => [row.dataset.aspect, row]));
    // Keep unsaved details and expanded guides when the vocabulary changes in another tab.
    for (const [aspect, row] of rows) if (!aspects.has(aspect)) row.remove();
    let index = 0;
    for (const aspect of aspects) {
      const guide = aspectGuide(aspect, vocabulary.contexts);
      const row = rows.get(aspect) ?? decisionRow(aspect, guide, index === 0);
      if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
      index++;
      const instruction = row.querySelector('.oe-instruction');
      if (instruction && instruction.textContent !== guide.instruction) instruction.textContent = guide.instruction;
      const entry = records.get(aspect);
      const mode = entry?.mode ?? 'clear';
      row.dataset.mode = mode;
      const from = inherited.get(aspect);
      const origin = row.querySelector('.oe-inherited');
      origin.hidden = !from;
      if (from) {
        const source = from.group.title || t('未命名参考组', 'Untitled group');
        const choice = from.decision.mode === 'take' ? t('借用', 'Take') : t('避开', 'Avoid');
        const detail = from.decision.detail ? ' · ' + from.decision.detail : '';
        origin.textContent = t(
          (mode === 'clear' ? '沿用' : '已覆盖') + '「' + source + '」的' + choice,
          (mode === 'clear' ? 'Inherited from ' : 'Overrides ') + source + ' · ' + choice
        ) + detail;
      }
      for (const choice of row.querySelectorAll('.oe-choice')) {
        choice.setAttribute('aria-pressed', String(choice.dataset.mode === mode));
        choice.disabled = row.hasAttribute('aria-busy');
      }
      const field = row.querySelector('textarea');
      const detail = entry?.detail ?? '';
      if (field.defaultValue !== detail) {
        if (field.value === field.defaultValue) field.value = detail;
        field.defaultValue = detail;
      }
      const details = row.querySelector('details');
      const editing = details.open && (field.value !== field.defaultValue || details.contains(document.activeElement));
      details.hidden = mode === 'clear' && !editing;
      row.querySelector('summary').textContent = detail || t('添加具体说明', 'Add details');
      row.querySelector('[type=submit]').disabled = mode === 'clear' || row.hasAttribute('aria-busy');
    }
  }

  async function saveDecision(row, mode) {
    if (row.hasAttribute('aria-busy')) return;
    const session = active;
    const field = row.querySelector('textarea');
    const draft = field.value;
    const op = { kind: session.kind, id: session.id, aspect: row.dataset.aspect, mode };
    if (mode !== 'clear' && draft !== field.defaultValue) op.detail = draft;
    if (mode === row.dataset.mode && op.detail === undefined) return;
    // Clearing the last decision on a non-favorite keeps its row available until close.
    if (mode === 'clear') session.extra.add(op.aspect);
    row.setAttribute('aria-busy', 'true');
    refreshDecisions();
    try {
      await mutate('decision.set', op);
      if (active === session) {
        if (field.value === draft) field.value = field.defaultValue;
        if (mode === 'clear' && field.value === field.defaultValue) row.querySelector('details').open = false;
      }
    } finally {
      row.removeAttribute('aria-busy');
      if (active === session) refreshDecisions();
    }
  }

  function render(next) {
    board = next;
    if (!active) return;
    const refs = active.mode === 'batch-notes' ? active.items : [active];
    if (!refs.every(object)) return close();
    const key = selectionKey(selected(board));
    if (key !== active.selection && key !== selectionKey(refs)) return close();
    active.selection = key;
    const hadFocus = el.contains(document.activeElement);
    if (active.mode === 'notes') refreshNotes();
    else if (active.mode === 'decisions') refreshDecisions();
    if (hadFocus && document.activeElement === document.body) el.focus({ preventScroll: true });
    schedulePosition();
  }

  function open({ kind, id, mode, anchor, items }) {
    if (!board || !anchor?.isConnected) return;
    const batch = mode === 'batch-notes';
    if (batch) {
      if (!items?.length || !items.every(item => item.kind === 'card' && object(item))) return;
    } else {
      const supported = mode === 'decisions' ? ['card', 'pool'].includes(kind) : mode === 'notes' && kind === 'card';
      if (!supported || !object({ kind, id })) return;
    }
    const fallback =
      anchor.closest('[data-card-id],[data-pool-id]') ?? anchor;
    if (
      active?.mode === mode &&
      (batch ? selectionKey(active.items) === selectionKey(items) : active.kind === kind && active.id === id)
    ) {
      active.anchor = anchor;
      active.fallback = fallback;
      render(board);
      return;
    }
    close();
    active = {
      kind,
      id,
      mode,
      anchor,
      fallback,
      selection: selectionKey(selected(board)),
    };
    if (mode === 'decisions') active.extra = new Set();
    if (batch) active.items = items.map(({ kind, id }) => ({ kind, id }));
    el.dataset.mode = mode;
    const names = {
      notes: t('图片备注', 'Image notes'),
      decisions: kind === 'pool' ? t('AI 读图说明与本组取舍', 'Reading guide · Group') : t('AI 读图说明与图片取舍', 'Reading guide · Image'),
      'batch-notes': t('给 ' + (items?.length ?? 0) + ' 张图片加备注', 'Add a note to ' + (items?.length ?? 0) + ' images'),
    };
    const head = make('header', 'oe-head');
    const heading = make('h2', 'oe-title', names[mode]);
    heading.id = 'oe-title';
    head.append(heading, removeButton('close', t('关闭', 'Close')));
    const body = make('div', 'oe-body');
    body.innerHTML = mode === 'decisions' ? decisionFields : noteFields;
    el.replaceChildren(head, body);
    el.hidden = false;
    render(board);
    observer.observe(el);
    observer.observe(fallback);
    reposition();
    const field = find('[name=draft]');
    (mode === 'decisions' ? el : field).focus({ preventScroll: true });
  }

  async function action(btn) {
    const session = active;
    if (!session) return;
    const { id, kind } = session;
    const tag = btn.closest('[data-tag]')?.dataset.tag;
    const noteId = btn.closest('[data-note]')?.dataset.note;
    switch (btn.dataset.action) {
      case 'close':
        return close(true);
      case 'toggle-guide': {
        const panel = btn.closest('.oe-decision').querySelector('.oe-guide');
        panel.hidden = !panel.hidden;
        btn.setAttribute('aria-expanded', String(!panel.hidden));
        return;
      }
      case 'decision-set':
        return saveDecision(btn.closest('.oe-decision'), btn.dataset.mode);
      case 'adopt-note':
        try {
          if (tag !== undefined) await mutate('note.promoteTag', { id, tag });
          else await mutate('note.patch', { id, noteId, patch: { adopted: btn.checked } });
        } catch (failure) {
          if (active === session) {
            session.model = undefined;
            render(board);
          }
          throw failure;
        }
        return;
      case 'remove-note':
        if (tag !== undefined) return mutate('tag.remove', { id, kind, tag });
        return mutate('note.remove', { id, noteId });
    }
  }

  async function submit(form) {
    const session = active;
    if (!session || form.dataset.saving) return;
    if (session.mode === 'decisions') {
      const row = form.closest('.oe-decision');
      if (row) return saveDecision(row, row.dataset.mode);
      const tags = ownTags(object(session), session.kind);
      const aspect = readAspectInput(tags, form.elements.draft);
      if (!aspect) return;
      if (!Array.from(find('.oe-decisions').children).some(row => row.dataset.aspect === aspect)) {
        // Previewing a preset outside this board's favorites must not select it.
        if (isPreset(aspect)) session.extra.add(aspect);
        else await mutate('decision.set', { kind: session.kind, id: session.id, aspect, mode: 'clear', custom: true });
      }
      if (active !== session) return;
      refreshDecisions();
      form.reset();
      const target = Array.from(find('.oe-decisions').children).find(row => row.dataset.aspect === aspect);
      target?.querySelector('.oe-choice').focus();
      return;
    }
    const field = form.elements.draft,
      original = field.value,
      text = original.trim();
    if (!text) return;
    const save = form.querySelector('[type=submit]');
    const adopted = form.elements.adopted?.checked;
    form.dataset.saving = 'true';
    save.disabled = true;
    try {
      if (session.mode === 'batch-notes') await mutate('items.note', { items: session.items, text, adopted });
      else await mutate('note.add', { id: session.id, text, adopted });
      if (active === session && field.value === original) {
        field.value = '';
        if (form.elements.adopted?.checked === adopted && adopted)
          form.elements.adopted.checked = false;
        if (document.activeElement === document.body) field.focus({ preventScroll: true });
      }
    } finally {
      delete form.dataset.saving;
      save.disabled = false;
    }
  }
  el.addEventListener('submit', (ev) => {
    ev.preventDefault();
    submit(ev.target).catch(error);
  });
  el.addEventListener('click', (ev) => {
    const target = ev.target.closest('button[data-action]');
    if (target) action(target).catch(error);
  });
  el.addEventListener('change', (ev) => {
    if (ev.target.matches('[data-action=adopt-note]')) action(ev.target).catch(error);
  });
  el.addEventListener('keydown', (ev) => {
    ev.stopPropagation();
    if (ev.isComposing || ev.keyCode === 229) return;
    if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey) && ev.target.tagName === 'TEXTAREA') {
      ev.preventDefault();
      ev.target.form.requestSubmit();
    }
  });
  document.addEventListener(
    'keydown',
    (ev) => {
      if (!active || ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        close(true);
      } else if (ev.target === document.body && (ev.key === 'Delete' || ev.key === 'Backspace')) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    },
    true
  );
  document.addEventListener(
    'pointerdown',
    (ev) => {
      if (active && ev.button !== 1 && !el.contains(ev.target) && !active.anchor.contains(ev.target))
        close();
    },
    true
  );
  return { open, render, close, reposition };
}
