import { t } from './i18n.js';
import { icon } from './icons.js';
import { captionFor, referenceLabel } from './reference-files.js';

// Keep a detail in place as the print enlarges, then let the hand move it.
function enableLoupe(button, image) {
  let x = 0, y = 0, drag;
  const keep = (v, limit) => Math.max(-limit, Math.min(limit, v));
  function pan(dx, dy) {
    const w = button.clientWidth, h = button.clientHeight;
    const scale = Math.min(w / image.naturalWidth, h / image.naturalHeight) * 2.5;
    x = keep(dx, Math.max(0, (scale * image.naturalWidth - w) / 2));
    y = keep(dy, Math.max(0, (scale * image.naturalHeight - h) / 2));
    image.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(2.5)';
  }
  button.addEventListener('click', e => {
    if ((drag?.moved && e.detail) || !image.naturalWidth) return;
    const zoomed = button.classList.toggle('is-enlarged');
    button.title = zoomed ? t('还原大小', 'Reset zoom') : t('放大查看', 'Zoom in');
    button.setAttribute('aria-label', button.title + ' · ' + image.alt);
    button.setAttribute('aria-pressed', String(zoomed));
    if (!zoomed) { image.style.transform = ''; return; }
    const box = button.getBoundingClientRect();
    if (e.detail) pan((box.left + box.width / 2 - e.clientX) * 1.5, (box.top + box.height / 2 - e.clientY) * 1.5);
    else pan(0, 0);
  });
  button.addEventListener('pointerdown', e => {
    drag = null;
    if (!button.classList.contains('is-enlarged') || e.button !== 0) return;
    button.setPointerCapture(e.pointerId);
    drag = { x, y, startX: e.clientX, startY: e.clientY };
  });
  button.addEventListener('pointermove', e => {
    if (!drag || !button.hasPointerCapture(e.pointerId)) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (drag.moved) pan(drag.x + dx, drag.y + dy);
  });
  return () => {
    if (button.classList.contains('is-enlarged')) pan(x, y);
  };
}

export function mountLightTable({ getItems, beforeOpen }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'light-table';
  const title = t('灯箱', 'Light table');
  dialog.setAttribute('aria-label', title);
  const closeLabel = t('关闭灯箱', 'Close light table');
  dialog.innerHTML = `
    <header>
      <h2>${title}</h2>
      <div class="lt-modes" role="group" aria-label="${t('查看方式', 'View mode')}">
        <button type="button" data-single>${t('单张', 'Single')}</button>
        <button type="button" data-compare>${t('并排', 'Compare')}</button>
      </div>
      <button type="button" data-close aria-label="${closeLabel}" title="${closeLabel} (Esc)">${icon('close')}</button>
    </header>
    <div class="lt-stage" aria-live="polite" tabindex="-1" autofocus></div>
    <footer>
      <button type="button" data-prev>${icon('down')}</button>
      <div class="lt-strip" role="group" aria-label="${t('底片', 'Filmstrip')}"></div>
      <button type="button" data-next>${icon('down')}</button>
    </footer>`;
  document.body.append(dialog);
  const find = selector => dialog.querySelector(selector);
  const stage = find('.lt-stage'), strip = find('.lt-strip');
  const single = find('[data-single]'), compare = find('[data-compare]');
  const prev = find('[data-prev]'), next = find('[data-next]');
  const pageSize = 4;
  let prints = [], index, comparing, focused, clampLoupe;
  function arrange() {
    const photos = [...stage.querySelectorAll('img')];
    if (!photos.length) return;
    const ratios = photos.map(image => {
      const value = image.naturalWidth / image.naturalHeight || .8;
      image.parentElement.style.aspectRatio = value;
      return Math.min(2.4, Math.max(.45, value));
    });
    const ratio = ratios.reduce((sum, value) => sum + value, 0) / photos.length;
    const room = stage.clientWidth / Math.max(1, stage.clientHeight - 34) / ratio;
    let columns = room >= 1 ? photos.length : 1;
    if (photos.length === 4 && room > .5 && room < 2) columns = 2;
    // Equalize photo heights on horizontal spreads without cropping the originals.
    stage.style.gridTemplateColumns = columns === photos.length
      ? ratios.map(value => 'minmax(0, ' + value / Math.min(...ratios) + 'fr)').join(' ')
      : 'repeat(' + columns + ', minmax(0, 1fr))';
  }
  new ResizeObserver(() => {
    arrange();
    clampLoupe?.();
  }).observe(stage);

  function printAt(i) {
    const { src, label, caption } = prints[i];
    const figure = document.createElement('figure');
    figure.innerHTML = '<button type="button"><img draggable="false" alt=""></button><figcaption><span></span><span></span></figcaption>';
    const image = figure.querySelector('img'), button = figure.querySelector('button');
    image.onload = arrange;
    image.onerror = () => { image.alt = t('原图加载失败', 'Unable to load the original'); };
    image.src = src;
    image.alt = label;
    button.title = comparing ? t('单张查看', 'View single image') : t('放大查看', 'Zoom in');
    button.setAttribute('aria-label', button.title + ' · ' + label);
    if (comparing) button.onclick = () => render(i, false);
    else clampLoupe = enableLoupe(button, image);
    const text = figure.querySelector('figcaption');
    text.firstChild.textContent = label;
    text.lastChild.textContent = caption;
    text.title = caption;
    return figure;
  }

  function render(at, multiple) {
    clampLoupe = null;
    focused = at;
    comparing = multiple;
    index = comparing ? at - at % pageSize : at;
    const count = comparing ? pageSize : 1;
    single.setAttribute('aria-pressed', String(!comparing));
    compare.setAttribute('aria-pressed', String(comparing));
    prev.ariaLabel = prev.title = comparing ? t('上一页', 'Previous page') : t('上一张', 'Previous image');
    next.ariaLabel = next.title = comparing ? t('下一页', 'Next page') : t('下一张', 'Next image');
    find('footer').hidden = prints.length <= count;
    stage.replaceChildren(...prints.slice(index, index + count).map((_, i) => printAt(index + i)));
    arrange();
    for (const [i, thumb] of [...strip.children].entries()) {
      thumb.setAttribute('aria-pressed', String(i >= index && i < index + count));
    }
    strip.children[index].scrollIntoView({ block: 'nearest', inline: 'center' });
    stage.focus({ preventScroll: true });
  }

  function turn(direction) {
    const step = comparing ? pageSize : 1;
    if (prints.length <= step) return;
    const to = index + direction * step;
    render(to < 0 ? prints.length - 1 : to >= prints.length ? 0 : to, comparing);
  }
  function open(id) {
    const { items, selectedIds, labels } = getItems(id);
    if (!items.length || dialog.open) return false;
    const chosen = new Set(selectedIds);
    const byNumber = new Map();
    for (const entry of items) {
      if (!byNumber.has(entry.number) || chosen.has(entry.id)) byNumber.set(entry.number, entry);
    }
    const sorted = [...byNumber.values()].sort((a, b) => a.number - b.number);
    const selection = items.filter(entry => chosen.has(entry.id)).sort((a,b) => a.number - b.number);
    const multiple = selection.length > 1;
    beforeOpen?.();
    prints = (multiple ? selection : sorted).map(({ id, src, title, number, group }) => {
      const basic = referenceLabel(number);
      const label = multiple ? labels.get(id).label : basic;
      const name = captionFor(title || '', basic);
      const caption = [group, name !== basic && name].filter(Boolean).join('  /  ');
      return { id, src, label, caption };
    });
    strip.replaceChildren(...prints.map(({ src, label, caption }, i) => {
      const thumb = document.createElement('button');
      thumb.title = [label, caption].filter(Boolean).join(' · ');
      thumb.ariaLabel = label;
      thumb.innerHTML = '<img loading="lazy" draggable="false" alt="">';
      thumb.firstChild.src = src;
      thumb.onclick = () => render(i, false);
      return thumb;
    }));
    find('.lt-modes').hidden = prints.length < 2;
    dialog.showModal();
    render(multiple ? 0 : Math.max(0, sorted.indexOf(selection[0])), multiple);
    return true;
  }

  single.onclick = () => render(focused, false);
  compare.onclick = () => render(focused, true);
  prev.onclick = () => turn(-1);
  next.onclick = () => turn(1);
  find('[data-close]').onclick = () => dialog.close();
  dialog.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === 'ArrowLeft') turn(-1);
    else if (e.key === 'ArrowRight') turn(1);
    else if (e.key === ' ' && !e.target.closest('button')) {
      if (!e.repeat) dialog.close();
    } else return;
    e.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    stage.replaceChildren();
    strip.replaceChildren();
    prints = [];
    clampLoupe = null;
  });
  return { open, isOpen: () => dialog.open };
}
