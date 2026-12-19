import { t } from './i18n.js';
import { boardPrints } from './proofs.js';
import { annotationLabels } from './reference-files.js';

function button(css, text, click) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = css;
  el.textContent = text;
  el.onclick = click;
  return el;
}

export function createGroupDescription({ poolId, edit, locate, toggle }) {
  const el = document.createElement('section');
  el.className = 'mdb-description';
  el.setAttribute('aria-label', t('组说明', 'Group notes'));
  el.innerHTML = '<div class="mdb-pool-tag-heading">' + t('组说明', 'Group notes') + '</div><div class="group-note-list"></div>';
  const add = () => edit({ poolId });
  const another = button('group-note-add', t('＋ 续写', '+ Add'), add);
  el.firstElementChild.append(another);
  const list = el.lastElementChild;
  let previous;

  function update(notes, refs, height) {
    el.style.height = height + 'px';
    const key = JSON.stringify(notes.map(n => [n.id, n.text, n.adopted, n.cardIds.map(id => [id, refs.get(id)])]));
    if (previous === key) return;
    previous = key;
    another.hidden = !notes.length;
    if (!notes.length) {
      list.replaceChildren(button('group-note-empty', t('写下这组图放在一起的理由…', 'What connects these images?'), add));
      return;
    }
    const top = list.scrollTop;
    list.replaceChildren(...notes.map(note => {
      const entry = document.createElement('div');
      entry.className = 'group-note';
      entry.dataset.noteId = note.id;
      const body = button('group-note-text', note.text, () => edit({ poolId, id: note.id }));
      body.title = t('编辑组说明', 'Edit group note');
      const citations = document.createElement('div');
      citations.className = 'group-note-refs';
      for (const id of note.cardIds) {
        const ref = refs.get(id);
        if (!ref) continue;
        const link = button('', ref.label, () => locate(id));
        link.title = ref.title;
        citations.append(link);
      }
      const adopt = button('group-note-adopt', note.adopted ? t('✓ 已采用', '✓ In brief') : t('生成时采用', 'Use in output'), () => toggle(note.id, !note.adopted));
      adopt.setAttribute('aria-pressed', String(!!note.adopted));
      adopt.title = note.adopted ? t('从创作简报中移除，保留在画板上', 'Remove from the brief and keep on the board') : t('把这条说明写入创作简报', 'Include in the brief');
      entry.append(body, citations, adopt);
      return entry;
    }));
    list.scrollTop = top;
  }
  return { el, update };
}

// Only the draft is in screen space. Saved text, references and adoption
// stay on the sheet at every zoom level.
export function createDescriptionEditor({ getBoard, beforeOpen, mutate, locate }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'description-dialog';
  dialog.setAttribute('aria-label', t('编辑组说明', 'Edit group note'));
  document.body.append(dialog);
  let busy = false;
  dialog.oncancel = e => { if (busy) e.preventDefault(); };

  function open({ poolId, ids = [], id }) {
    if (dialog.open || busy) return;
    const board = getBoard();
    const group = board.pools.find(p => p.id === poolId);
    const prior = id && board.annotations.find(note => note.id === id);
    if (!group || (id && !prior)) return;
    beforeOpen();
    dialog.innerHTML = `<form class="description-form">
      <div class="description-heading">
        <h2>${t('组说明', 'Group notes')}</h2><span></span><button type="button" data-cancel>${t('取消', 'Cancel')}</button>
      </div>
      <textarea autofocus aria-label="${t('组说明内容', 'Group note text')}" placeholder="${t('这组参考里，有什么想保留下来？', 'What do you want to keep from this group?')}" maxlength="10000"></textarea>
      <div class="description-count"></div>
      <div class="description-strip" role="group" aria-label="${t('选择要引用的图片', 'Select images to link')}"></div>
      <div class="description-error" role="alert"></div>
      <div class="description-footer">
        <label title="${t('勾选后，这条组说明会进入创作简报', 'Include this group note in the brief')}"><input type="checkbox">${t('生成时采用', 'Use in output')}</label>
        <button type="button" class="danger-text" data-delete>${t('删除说明', 'Delete note')}</button>
        <button class="primary" title="${t('Ctrl + Enter 保存', 'Save with Ctrl + Enter')}" type="submit">${t('保存', 'Save')}</button>
      </div>
    </form>`;
    const form = dialog.firstElementChild;
    const find = q => form.querySelector(q);
    const input = find('textarea'), check = find('input'), del = find('[data-delete]');
    const error = find('[role=alert]');
    const name = group.title || t('未命名组', 'Untitled group');
    find('h2 + span').textContent = name;
    find('h2 + span').title = name;
    input.value = prior?.text ?? '';
    check.checked = prior?.adopted ?? false;
    del.hidden = !prior;
    find('[data-cancel]').onclick = () => dialog.close();

    const labels = annotationLabels(board.cards, board.pools);
    const selected = new Set(prior?.cardIds ?? ids);
    const prints = boardPrints(board);
    const strip = find('.description-strip');
    const count = find('.description-count');
    function enable() {
      find('[type=submit]').disabled = busy || !input.value.trim();
      count.textContent = selected.size ? t('已引用 ' + selected.size + ' 张图', selected.size + ' linked') : t('引用图片（可选）', 'Link images (optional)');
    }
    // Put selected pictures first in their original order. Other groups'
    // pictures are only shown when referenced explicitly, e.g. by a selection.
    const byId = new Map(prints.map(item => [item.id, item]));
    const photos = [...[...selected].map(id => byId.get(id)).filter(Boolean),
      ...prints.filter(p => p.card.poolId === poolId && !selected.has(p.id))];
    strip.hidden = count.hidden = !photos.length;
    for (const item of photos) {
      const thumb = button('', '', () => {
        if (!selected.delete(item.id)) selected.add(item.id);
        thumb.setAttribute('aria-pressed', String(selected.has(item.id)));
        enable();
      });
      const img = document.createElement('img');
      img.src = item.src;
      img.alt = '';
      img.loading = 'lazy';
      thumb.title = labels.get(item.id).title;
      thumb.append(img, labels.get(item.id).label);
      thumb.setAttribute('aria-pressed', String(selected.has(item.id)));
      strip.append(thumb);
    }
    function setBusy(value) {
      busy = value;
      for (const field of form.elements) field.disabled = value;
      enable();
    }
    async function commit(remove = false) {
      if (busy) return;
      const text = input.value.trim();
      if (!remove && !text) return;
      const patch = { text, adopted: check.checked, cardIds: [...selected] };
      setBusy(true);
      try {
        if (remove) await mutate('annotation.remove', { id });
        else if (prior) {
          for (const key of Object.keys(patch)) {
            if (JSON.stringify(prior[key]) === JSON.stringify(patch[key])) delete patch[key];
          }
          if (Object.keys(patch).length) await mutate('annotation.patch', { id, patch });
        } else await mutate('annotation.add', { poolId, ...patch });
        dialog.close();
        if (!remove) locate(poolId, !prior);
      } catch (err) {
        error.textContent = err.message;
      } finally { setBusy(false); }
    }
    del.onclick = () => {
      if (window.confirm(t('删除这条组说明？图片和图下备注都会保留。', 'Delete this group note? Images and card notes will be kept.'))) commit(true);
    };
    form.onsubmit = e => { e.preventDefault(); commit(); };
    input.oninput = enable;
    input.onkeydown = e => {
      if (!e.isComposing && (e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        form.requestSubmit();
      }
    };
    enable();
    dialog.showModal();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  return { open };
}
