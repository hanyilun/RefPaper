import { t } from './i18n.js';

export function createGroupHeading({ select, rename, describe, newChild, addImage, fit, remove, onError, onSaveState }) {
  const header = document.createElement('header');
  header.className = 'mdb-pool-header';
  header.innerHTML = `<div class="mdb-group-heading">
    <input class="mdb-pool-title" aria-label="${t('参考组名称', 'Group name')}" placeholder="${t('未命名组', 'Untitled group')}" autocomplete="off" maxlength="10000">
    </div>
    <div class="mdb-group-meta"><span></span><button type="button" title="${t('定位本组说明或开始写作', 'Go to notes or add one')}">${t('写组说明', 'Add group note')}</button></div>
    <div class="mdb-group-actions">
      <button type="button" class="mdb-child-handle" aria-label="${t('添加子组', 'Add subgroup')}" title="${t('点击添加子组，拖动指定位置', 'Click to add a subgroup, or drag to position it')}">${t('＋ 子组', '+ Group')}</button>
      <button type="button" class="mdb-group-add-image" aria-label="${t('添加图片到本组', 'Add images to this group')}" title="${t('选择图片添加到本组', 'Choose images for this group')}">${t('＋ 图片', '+ Image')}</button>
      <button type="button" class="mdb-group-fit" aria-label="${t('适应内容', 'Fit to contents')}" title="${t('让组边界适应内容', 'Fit group to contents')}">${t('适应', 'Fit')}</button>
      <button type="button" class="mdb-group-delete" aria-label="${t('删除参考组', 'Delete group')}" title="${t('删除参考组', 'Delete group')}">${t('删除', 'Delete')}</button>
    </div>`;
  const title = header.querySelector('input');
  const plus = header.querySelector('.mdb-child-handle');
  const count = header.querySelector('.mdb-group-meta span');
  const summary = header.querySelector('.mdb-group-meta button');
  summary.onclick = describe;
  header.querySelector('.mdb-group-add-image').onclick = addImage;
  let saved = '', draft = null, timer, sending, failed = false;

  function update(name, photos, notes) {
    if (photos !== undefined) {
      count.textContent = photos + t(' 张图', photos === 1 ? ' image' : ' images');
      summary.textContent = notes ? notes + t(' 条组说明', notes === 1 ? ' group note' : ' group notes') : t('写组说明', 'Add group note');
    }
    saved = name;
    const value = draft ?? name;
    if (!title.matches(':focus') || title.value.trim() !== value) {
      if (title.value !== value) title.value = value;
    }
    title.title = (value || t('未命名组', 'Untitled group')) + t(' · 点击改名，拖动移动参考组', ' · Click to rename, drag to move');
  }

  function flush() {
    clearTimeout(timer);
    if (draft === null) return;
    const name = draft.trim();
    if (sending?.name === name) return sending.task;
    if (!sending && name === saved) { draft = null; failed = false; update(saved); onSaveState(); return; }
    const request = { name };
    sending = request;
    request.task = rename(name).then(() => {
      if (sending === request) {
        failed = false;
        if (draft?.trim() === name) draft = null;
      }
    }).catch(error => {
      if (sending === request) failed = true;
      throw error;
    }).finally(() => {
      if (sending === request) sending = null;
      update(saved);
      onSaveState();
    });
    return request.task;
  }

  function change(value) {
    failed = false;
    draft = value;
    onSaveState();
    update(saved);
    clearTimeout(timer);
    timer = setTimeout(() => Promise.resolve(flush()).catch(onError), 450);
  }
  title.addEventListener('focus', select);
  title.addEventListener('compositionstart', () => { clearTimeout(timer); });
  title.addEventListener('input', e => {
    if (e.isComposing) { draft = title.value; onSaveState(); return; }
    change(title.value);
  });
  title.addEventListener('compositionend', () => change(title.value));
  title.addEventListener('blur', () => { Promise.resolve(flush()).catch(onError); });
  title.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') { clearTimeout(timer); draft = null; failed = false; title.value = saved; onSaveState(); }
      title.blur();
      header.closest('.mdb-viewport')?.focus({ preventScroll: true });
    }
  });
  plus.addEventListener('click', e => {
    // The canvas handles pointer clicks and drags. Keyboard activation is a native click.
    if (e.detail === 0) Promise.resolve(newChild()).catch(onError);
  });
  header.querySelector('.mdb-group-fit').addEventListener('click', () => {
    select();
    Promise.resolve(fit()).catch(onError);
  });
  header.querySelector('.mdb-group-delete').addEventListener('click', () => {
    Promise.resolve(remove()).catch(onError);
  });
  return {
    header, title, plus, update, flush,
    get draft() { return draft?.trim(); },
    get failed() { return failed; },
    dispose() { clearTimeout(timer); },
  };
}
