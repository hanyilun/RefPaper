import { t } from './i18n.js';
import { sourceFiles } from './reference-files.js';
import { chosenDecisions, creativeBriefHtml, creativeBriefText } from './creative-brief.js';
import { asDataURL } from './imports.js';
import { makeZip } from './zip.js';

export function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function readOriginal(asset, signal) {
  const response = await fetch(asset.url, { signal });
  if (!response.ok) throw new Error(t('无法读取原图「' + asset.name + '」。', 'Unable to read “' + asset.name + '”.'));
  return response.blob();
}

export function exportBoardDialog(board) {
  if (!board || document.getElementById('export-dialog')) return;
  const files = sourceFiles(board);
  const controller = new AbortController();
  const { signal } = controller;
  const title = board.settings.name || board.pools.find(p => !p.parentId && p.title)?.title || '';
  const base = Array.from(title).slice(0, 80).join('')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().replace(/[. ]+$/, '');
  const suffix = base ? '-' + base : '';
  const dialog = document.createElement('dialog');
  dialog.id = 'export-dialog';
  dialog.className = 'mdb-export';
  dialog.setAttribute('aria-labelledby', 'export-title');
  const promptTitle = t('给 AI 的话', 'AI prompt');
  dialog.innerHTML = `
    <header>
      <h2 id="export-title">${t('导出创作简报', 'Export brief')}</h2>
      <button type="button" class="icon-btn" data-close aria-label="${t('关闭', 'Close')}">×</button>
    </header>
    <div class="export-views" role="group" aria-label="${t('简报视图', 'Brief views')}">
      <button type="button" data-view="preview" aria-pressed="true">${t('简报预览', 'Preview')}</button>
      <button type="button" data-view="edit" aria-pressed="false">${t('编辑给 AI 的话', 'Edit AI prompt')}</button>
      <span data-count></span>
    </div>
    <iframe data-preview sandbox="" referrerpolicy="no-referrer" title="${t('导出的 HTML 创作简报', 'HTML brief preview')}"></iframe>
    <textarea id="export-prompt" data-prompt aria-label="${promptTitle}"
      placeholder="${t('写下这次想和 AI 讨论什么…', 'Describe what you want the AI to do…')}" hidden></textarea>
    <div class="export-footer">
      <button type="button" class="subtle-btn" data-download="zip">${t('仅下载原图 ZIP', 'Originals (ZIP)')}</button>
      <button type="button" class="subtle-btn" data-copy>${t('复制文字', 'Copy text')}</button>
      <button type="button" class="primary" data-download="html">${t('下载 HTML 简报', 'Download HTML brief')}</button>
    </div>
    <p class="export-status" data-status role="status"></p>`;
  const find = selector => dialog.querySelector(selector);
  const preview = find('[data-preview]');
  const prompt = find('[data-prompt]');
  const status = find('[data-status]');
  const copy = find('[data-copy]');
  const htmlButton = find('[data-download="html"]');
  const zipButton = find('[data-download="zip"]');
  const decisionLists = [...board.cards.map(card => card.decisions),
    ...board.pools.map(pool => pool.referenceTags?.decisions)];
  const decisionCount = decisionLists.reduce((n, list) => n + chosenDecisions(list).length, 0);
  const imageCount = files.size + t(' 张原图', files.size === 1 ? ' original' : ' originals');
  find('[data-count]').textContent = imageCount + ' · ' + decisionCount +
    t(' 项取舍', decisionCount === 1 ? ' decision' : ' decisions');
  prompt.value = creativeBriefText(board, files);
  let images, lastText, htmlBlob, previewUrl;
  let savingHtml = false, savingZip = false;
  function updateButtons() {
    copy.disabled = !prompt.value.trim();
    htmlButton.disabled = savingHtml || !(board.pools.length || files.size || prompt.value.trim() || board.settings.goal || board.settings.direction || board.settings.constraints);
    zipButton.disabled = savingZip || !files.size;
  }
  async function embedImages() {
    const data = new Map();
    for (const [id, { asset }] of files) {
      data.set(id, await asDataURL(await readOriginal(asset, signal)));
      signal.throwIfAborted();
    }
    return data;
  }
  async function documentBlob() {
    if (htmlBlob && lastText === prompt.value) return htmlBlob;
    images ??= embedImages().catch(err => { images = undefined; throw err; });
    const data = await images;
    signal.throwIfAborted();
    const value = prompt.value;
    htmlBlob = new Blob([creativeBriefHtml(board, files, data, value)], { type: 'text/html;charset=utf-8' });
    lastText = value;
    return htmlBlob;
  }
  function report(error) {
    if (!signal.aborted) status.textContent = error.message || t('导出失败，请重试。', 'Export failed. Please try again.');
  }
  async function showPreview() {
    const blob = await documentBlob();
    if (signal.aborted || preview.hidden) return;
    const url = URL.createObjectURL(blob);
    preview.src = url;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = url;
    if (files.size) status.textContent = t('参考图已嵌入 HTML，下载后可离线打开。', 'The HTML includes the reference images and opens offline.');
    else if (board.pools.length) status.textContent = t('参考组已写入简报。', 'The brief includes the reference groups.');
    else status.textContent = t('可在「编辑给 AI 的话」中填写任务，或回到画板添加参考图。', 'Choose “Edit AI prompt” to describe your task, or return to the board to add images.');
  }
  for (const button of dialog.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => {
      const editing = button.dataset.view === 'edit';
      for (const view of dialog.querySelectorAll('[data-view]')) {
        view.setAttribute('aria-pressed', String(view === button));
      }
      prompt.hidden = !editing;
      preview.hidden = editing;
      if (editing) prompt.focus();
      else showPreview().catch(report);
    });
  }
  prompt.addEventListener('input', () => { updateButtons(); status.textContent = ''; });
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(prompt.value);
      status.textContent = t('文字已复制。', 'Text copied.');
    } catch {
      find('[data-view="edit"]').click();
      prompt.select();
      status.textContent = t('文字已选中，按 Ctrl+C 复制。', 'Text selected. Press Ctrl+C to copy.');
    }
  });
  htmlButton.addEventListener('click', async () => {
    savingHtml = true;
    updateButtons();
    try {
      const blob = await documentBlob();
      signal.throwIfAborted();
      download(blob, t('创作简报', 'Creative-brief') + suffix + '.html');
      status.textContent = t('已导出 HTML，可直接打开查看简报和参考图。', 'Open the downloaded HTML to view the brief and references.');
    } catch (err) { report(err); }
    finally { savingHtml = false; updateButtons(); }
  });
  zipButton.addEventListener('click', async () => {
    savingZip = true;
    updateButtons();
    status.textContent = t('正在整理原图…', 'Preparing originals…');
    try {
      const entries = [];
      for (const { asset, name } of files.values()) {
        entries.push({ name, blob: await readOriginal(asset, signal) });
      }
      const blob = await makeZip(entries);
      signal.throwIfAborted();
      download(blob, t('参考原图', 'Originals') + suffix + '.zip');
      status.textContent = t('已导出 ' + imageCount + '。', 'Exported ' + imageCount + '.');
    } catch (err) { report(err); }
    finally { savingZip = false; updateButtons(); }
  });
  find('[data-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    controller.abort();
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    dialog.remove();
  }, { once: true });
  updateButtons();
  document.body.append(dialog);
  dialog.showModal();
  status.textContent = t('正在准备简报…', 'Preparing brief…');
  showPreview().catch(report);
}
