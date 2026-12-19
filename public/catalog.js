import { t } from './i18n.js';
import { allAspects, aspectLabel, boardCustomAspects, groupedAspects, resolveAspectInput, vocabularyOf } from './lenses.js';
import { contexts, createCatalogActions, markedWords, recommendationCounts } from './catalog-actions.js';
import { contextSketch } from './context-sketches.js';
import { contextHint, contextLabel } from './vocabulary.js';
import { createWordStudy } from './word-study.js';

const $ = id => document.getElementById(id);
function el(tag, cls, text = '') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function button(cls, label, action) {
  const btn = el('button', cls, label);
  btn.type = 'button';
  btn.onclick = action;
  return btn;
}
const pressed = (btn, on) => btn.setAttribute('aria-pressed', String(on));
const active = (names, name) => names.length ? names.includes(name) : name === '通用';

export function createCatalog({ getBoard, mutate, onError, onCatalog, onLocate, onGroup, onView, onBoard }) {
  const root = $('catalog'), picker = $('context-picker');
  const run = task => task.catch(onError);
  const actions = createCatalogActions({ getBoard, mutate, changed: updateUndo });
  root.innerHTML = `
    <div class="atlas">
      <header class="atlas-head">
        <h2>${t('创作语境', 'Context')}</h2><span class="atlas-caption"></span>
        <button type="button" class="atlas-undo" title="${t('只撤销对语境或常用标签的更改', 'Undo the last change to contexts or favorites')}" disabled>${t('撤销更改', 'Undo')}</button>
        <button type="button" class="atlas-return">${t('回到画板 ↗', 'Canvas ↗')}</button>
      </header>
      <div class="atlas-samples" role="group" aria-label="${t('选择创作语境，可多选', 'Choose one or more contexts')}"></div>
      <div class="atlas-body">
        <section class="atlas-index" aria-label="${t('词条目录', 'Tag index')}">
          <div class="atlas-tools">
            <div class="atlas-filters" role="group" aria-label="${t('筛选词条', 'Filter tags')}"></div>
            <input class="atlas-search" type="search" aria-label="${t('搜索标签或分类', 'Find tags or categories')}" placeholder="${t('搜索标签或分类', 'Find tags or categories')}" autocomplete="off">
          </div>
          <div class="atlas-lines"><div class="atlas-rows"></div><p class="atlas-empty" hidden></p></div>
          <form class="atlas-new">
            <input name="word" placeholder="${t('自定义标签', 'Custom tag')}" aria-label="${t('自定义标签名称', 'Custom tag name')}" autocomplete="off" maxlength="500">
            <button>${t('＋ 加入常用', '＋ Add to favorites')}</button>
            <button type="button" class="atlas-restore">${t('恢复推荐', 'Restore suggestions')}</button>
            <button type="button" class="atlas-clear">${t('清空常用', 'Clear favorites')}</button>
          </form>
        </section>
        <div class="atlas-entry">
          <button type="button" class="atlas-list-back">${t('← 词条目录', '← Tag index')}</button>
          <aside class="word-study" aria-label="${t('词条详情', 'Tag details')}"></aside>
        </div>
      </div>
    </div>`;
  const find = cls => root.querySelector('.' + cls);
  const pickerList = el('div', 'ctx-list');
  pickerList.setAttribute('role','group');
  pickerList.setAttribute('aria-label',t('选择创作语境，可多选', 'Choose one or more contexts'));
  const pickerFull = button('ctx-full',t('完整词库 ↗', 'Full index ↗'),() => onCatalog());
  const pickerUndo = button('ctx-undo',t('撤销', 'Undo'),() => run(actions.undo()));
  pickerUndo.title = t('撤销上一次语境或常用词更改', 'Undo the last change to contexts or favorites');
  const summary = el('span','ctx-summary');
  const pickerFoot = el('div', 'ctx-foot');
  pickerFoot.append(summary,pickerUndo,pickerFull);
  picker.append(pickerList,pickerFoot);
  let current, selection, filter = 'all', preview, listKey, lastStudy;
  let customWords = [], marked = new Set(), favorites = new Set();
  const samples = new Map(), entries = new Map(), tabs = new Map();
  const study = createWordStudy(find('word-study'), {
    onWord: word => explore(word, true), onLocate, onGroup, onView,
    onFavorite: word => run(actions.toggle(word)),
  });
  const search = find('atlas-search'), lines = find('atlas-lines'), form = find('atlas-new');
  const choose = name => {
    preview = undefined;
    paint();
    run(actions.choose(name));
  };
  for (const [i, context] of contexts.entries()) {
    const { name } = context;
    const sample = button('atlas-sample','',() => choose(name));
    sample.innerHTML = contextSketch(name);
    sample.append(el('span','atlas-sample-name',contextLabel(name)), el('small','atlas-sample-no',String(i).padStart(2,'0')));
    sample.setAttribute('aria-label', contextLabel(name));
    const quick = i ? button('ctx-choice','',() => choose(name)) : document.querySelector('.ctx-default');
    if (i) {
      quick.innerHTML = contextSketch(name);
      quick.append(el('span','',contextLabel(name)));
      pickerList.append(quick);
    } else quick.onclick = () => choose(name);
    quick.setAttribute('aria-label', contextLabel(name));
    quick.title = context.instruction;
    quick.disabled = true;
    for (const btn of [sample, quick]) {
      btn.onpointerenter = () => showPreview(context);
      btn.onfocus = () => { if (btn.matches(':focus-visible')) showPreview(context); };
      btn.onpointerleave = btn.onblur = () => { if (preview === context) showPreview(); };
    }
    samples.set(name, {sample,quick});
    find('atlas-samples').append(sample);
  }
  function showPreview(context) {
    preview = context;
    paint();
  }
  function updateUndo() {
    pickerUndo.disabled = find('atlas-undo').disabled = !actions.canUndo;
  }
  for (const [key,label] of [['all',t('全部词条', 'All tags')],['favorites',t('常用', 'Favorites')],['marked',t('已标记', 'Marked')]]) {
    const tab = button('atlas-tab',label,() => {
      filter = key;
      lines.scrollTop = 0;
      showList();
      filterWords();
    });
    tab.append(el('small',''));
    tabs.set(key, tab);
    find('atlas-filters').append(tab);
  }
  find('atlas-undo').onclick = () => run(actions.undo());
  find('atlas-clear').onclick = () => run(actions.clear());
  find('atlas-restore').onclick = () => run(actions.restore());
  find('atlas-return').onclick = onBoard;
  find('atlas-list-back').onclick = () => showList(true);
  function showList(focus = false) {
    root.classList.remove('reading');
    if (focus) entries.get(selection)?.title.focus({preventScroll:true});
  }
  function chooseDefault() {
    const preferred = ['媒介语言','视觉张力','视觉层级',...marked].find(w => marked.has(w));
    return preferred ?? (current.contexts.length ? '视觉层级' : '媒介语言');
  }
  function explore(word, reveal = false) {
    if (!entries.has(word)) return;
    if (reveal && entries.get(word).item.hidden) {
      filter = 'all';
      search.value = '';
      filterWords();
    }
    selection = word;
    root.classList.add('reading');
    paintSelection();
    renderStudy();
    if (reveal) {
      const entry = entries.get(word).item;
      const box = entry.getBoundingClientRect(), frame = lines.getBoundingClientRect();
      if (box.top < frame.top || box.bottom > frame.bottom) lines.scrollTop += box.top - frame.top - lines.clientHeight/2;
    }
  }
  function paintSelection() {
    for (const [word,{title}] of entries) {
      if (word === selection) title.setAttribute('aria-current','true');
      else title.removeAttribute('aria-current');
    }
  }
  function renderStudy() {
    const board = getBoard();
    const key = [selection,board.revision].join('/');
    if (key === lastStudy) return;
    study.render(board,selection);
    lastStudy = key;
  }
  function buildEntries() {
    const key = JSON.stringify(customWords);
    if (key === listKey) return;
    listKey = key;
    entries.clear();
    const rows = groupedAspects([...allAspects,...customWords]).map(({name,short,aspects})=>{
      const row = el('div','atlas-row');
      const wrap = el('div','atlas-row-items');
      row.append(el('h3','',name), wrap);
      for (const word of aspects) {
        const label = aspectLabel(word);
        const item = el('span','atlas-item');
        const title = button('atlas-word',label,() => explore(word));
        const pin = button('atlas-pin','',() => run(actions.toggle(word)));
        item.append(title,pin);
        wrap.append(item);
        entries.set(word, { item, title, pin, match:[label,word,name,short].join(' ').toLowerCase() });
      }
      return row;
    });
    find('atlas-rows').replaceChildren(...rows);
    find('atlas-rows').style.setProperty('--row-count',rows.length);
  }
  function filterWords() {
    const term = search.value.trim().toLowerCase();
    const sources = { all:entries, favorites, marked };
    for (const [key,tab] of tabs) {
      pressed(tab,filter === key);
      tab.lastChild.textContent = sources[key].size;
    }
    let total = 0;
    for (const [word, entry] of entries) {
      entry.item.hidden = !sources[filter].has(word) || !entry.match.includes(term);
      if (!entry.item.hidden) total++;
    }
    for (const row of find('atlas-rows').children) row.hidden = !row.querySelector('.atlas-item:not([hidden])');
    find('atlas-rows').hidden = !total;
    const empty = find('atlas-empty');
    empty.hidden = !!total;
    if (!total) {
      empty.textContent = term ? t('没有匹配的词条', 'No matching tags') : filter === 'marked' ?
        t('在参考组或图片上圈选、划掉的词会出现在这里。', 'Tags you take or avoid on groups and images will appear here.') : t('从全部词条中挑选常用标签。', 'Choose favorites from All tags.');
      if (term && filter === 'all' && term.length <= 500) {
        empty.append(button('atlas-create', t('＋ 创建「', '＋ Create “') + search.value.trim() + t('」', '”'),() => addWord(search.value)));
      }
    }
  }
  function paint() {
    if (!current) return;
    const names = current.contexts;
    for (const [name,{sample,quick}] of samples) {
      pressed(sample,active(names,name));
      pressed(quick,active(names,name));
    }
    const tagCount = n => n + t(' 个标签', n === 1 ? ' tag' : ' tags');
    if (!preview) summary.textContent = (names.length ? names.length + t(' 个语境 · ', names.length === 1 ? ' context · ' : ' contexts · ') : '') + tagCount(favorites.size);
    else {
      const count = actions.preview(preview.name).length;
      summary.textContent = (preview.name === '通用' ? contextLabel(preview.name) : names.includes(preview.name) ? t('移除后', 'Remove →') : t('加入后', 'Add →')) + ' ' + tagCount(count);
    }
    if (root.hidden) return;
    const counts = recommendationCounts(names);
    const previewWords = new Set(preview?.aspects);
    root.classList.toggle('previewing',!!preview);
    const caption = find('atlas-caption');
    const hint = preview && contextHint(selection, preview.name);
    if (preview) {
      caption.replaceChildren(el('strong', '', hint ? aspectLabel(selection) + ' · ' + contextLabel(preview.name) : contextLabel(preview.name)),
        t('　', ' ') + (hint || preview.instruction));
    } else {
      caption.replaceChildren(t('悬停预览，点击叠加。', 'Hover to preview. Click to combine. '), el('span','atlas-tone',t('常用词', 'Favorites')), ' ',
        el('span','atlas-tone shared',t('多个语境推荐', 'Shared across contexts')));
    }
    for (const [word,{item,pin}] of entries) {
      const chosen = favorites.has(word);
      item.classList.toggle('is-favorite',chosen);
      item.classList.toggle('is-shared',chosen && counts.get(word) > 1);
      item.classList.toggle('is-preview',previewWords.has(word));
      const action = t((chosen ? '移出常用' : '加入常用') + '「' + aspectLabel(word) + '」',
        (chosen ? 'Remove “' : 'Add “') + aspectLabel(word) + (chosen ? '” from favorites' : '” to favorites'));
      pin.title = action;
      pin.setAttribute('aria-label',action);
      pin.textContent = chosen ? '−' : '＋';
    }
    paintSelection();
  }

  search.oninput = () => { lines.scrollTop=0; filterWords(); };
  function addWord(raw) {
    const text = raw.trim();
    if (!text) return form.elements.word.focus();
    const key = [...entries.keys()].find(w => aspectLabel(w) === text) ?? resolveAspectInput({}, text);
    actions.pin(key).then(() => {
      form.elements.word.value = search.value = '';
      filter = 'favorites';
      filterWords();
      explore(key,true);
    }).catch(onError);
  }
  form.onsubmit = e => { e.preventDefault(); addWord(form.elements.word.value); };
  function render(board) {
    current = vocabularyOf(board);
    actions.sync();
    favorites = new Set(current.favorites);
    $('vocabulary').disabled = false;
    for (const {quick} of samples.values()) quick.disabled = false;
    if (!root.hidden) {
      customWords = boardCustomAspects(board);
      marked = markedWords(board);
      buildEntries();
      if (!entries.has(selection)) selection = chooseDefault();
      filterWords();
      renderStudy();
    }
    updateUndo();
    paint();
  }
  function open(word) {
    preview = undefined;
    showList();
    render(getBoard());
    if (word) explore(word, true);
  }
  function escape() {
    if (root.hidden) return false;
    if (document.activeElement === form.elements.word) {
      form.elements.word.blur();
      return true;
    }
    if (search.value) { search.value=''; filterWords(); return true; }
    if (document.activeElement === search) { search.blur(); return true; }
    if (root.classList.contains('reading') && find('atlas-list-back').offsetWidth) { showList(true); return true; }
    return false;
  }
  return { render, open, escape, resetPreview:() => showPreview(), flush:actions.flush };
}
