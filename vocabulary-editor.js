import { t } from './i18n.js';
import {
  allAspects, aspectGuide, aspectLabel, boardCustomAspects, groupedAspects,
  isPreset, resolveAspectInput, suggestedAspects, vocabularyOf,
} from './lenses.js';
import { annotationLabels } from './reference-files.js';

function element(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}

function button(cls, text, action) {
  const el = element('button', cls, text);
  el.type = 'button';
  el.onclick = action;
  return el;
}

// Hold manual edits separately while trying different combinations, so that
// removing a context again won't lose a word added before the experiment.
export function vocabularyDraft(previous, manualEdits) {
  const initial = new Set(suggestedAspects(previous.contexts));
  const added = new Set(manualEdits?.added ?? previous.favorites.filter(word => !initial.has(word)));
  const removed = new Set(manualEdits?.removed ?? (previous.favorites.length ? [...initial].filter(word => !previous.favorites.includes(word)) : []));
  const value = structuredClone(previous);
  const manual = (word, enabled) => {
    if (enabled) { added.add(word); removed.delete(word); }
    else { removed.add(word); added.delete(word); }
  };
  function set(word, enabled) {
    manual(word, enabled);
    value.favorites = value.favorites.filter(item => item !== word);
    if (enabled) value.favorites.push(word);
    if (enabled && !isPreset(word) && !value.custom.includes(word)) value.custom.push(word);
  }
  function choose(contexts) {
    const suggested = suggestedAspects(contexts);
    value.contexts = contexts;
    value.favorites = [...new Set([...suggested.filter(word => !removed.has(word)), ...added])];
  }
  function clear() {
    added.clear();
    removed.clear();
    value.favorites = [];
  }
  function restore() { clear(); choose(value.contexts); }
  function fork() { return vocabularyDraft(value, { added, removed }); }
  return { value, set, choose, restore, clear, fork };
}

// A one-off selection here only changes the current card or group.
export function installVocabulary({ getBoard, mutate, beforeOpen, onCatalog }) {
  function open(kind, id) {
    const board = getBoard();
    if (!board || document.querySelector('.lexicon[open]')) return;
    const isCard = kind === 'card';
    const target = (isCard ? board.cards : board.pools).find(obj => obj.id === id);
    if (!target) return;
    const title = isCard ? annotationLabels(board.cards, board.pools).get(id)?.label :
      (target.title || t('未命名组', 'Untitled group'));
    const { contexts } = vocabularyOf(board);
    const custom = new Set(boardCustomAspects(board));
    const decisions = new Map(((isCard ? target : target?.referenceTags)?.decisions ?? []).map(d => [d.aspect, d.mode]));
    let mode = 'take';
    let busy = false;
    const entries = new Map();
    const dialog = document.createElement('dialog');
    dialog.className = 'lexicon is-picker';
    dialog.setAttribute('aria-labelledby', 'lex-title');
    dialog.innerHTML = `
      <header class="lex-heading">
        <h2 id="lex-title"></h2><span class="lex-board"></span>
        <button type="button" class="lex-close" aria-label="${t('关闭词库', 'Close tag picker')}" title="${t('关闭', 'Close')}">×</button>
      </header>
      <div class="lex-body">
        <section class="lex-catalog" aria-label="${t('标签目录', 'Tag index')}">
          <div class="lex-toolbar">
            <div class="lex-filters" role="group"></div>
            <input type="search" class="lex-search" aria-label="${t('搜索标签或分类', 'Find tags or categories')}" autocomplete="off" placeholder="${t('搜索标签或分类', 'Find tags or categories')}">
          </div>
          <div class="lex-lines">
            <div class="lex-words"></div>
            <div class="lex-empty" hidden></div>
          </div>
          <form class="lex-custom">
            <input name="word" aria-label="${t('自定义标签名称', 'Custom tag name')}" placeholder="${t('自定义标签', 'Custom tag')}" autocomplete="off" maxlength="500">
            <button type="submit"></button>
            <button class="lex-change" type="button">${t('打开完整词库', 'Open index')}</button>
          </form>
        </section>
      </div>
      <footer class="lex-bottom">
        <div class="lex-explanation"></div>
        <div class="lex-error" role="alert" hidden></div>
        <button type="button" class="lex-cancel">${t('取消', 'Cancel')}</button>
      </footer>`;
    const find = selector => dialog.querySelector(selector);
    const search = find('.lex-search'), form = find('.lex-custom');
    const error = find('.lex-error'), caption = find('.lex-explanation'), list = find('.lex-words');
    const add = find('[type=submit]'), field = form.elements.word;
    const close = () => { if (!busy) dialog.close(); };
    const subject = isCard ? '本图' : '本组';
    find('h2').textContent = t('添加标签', 'Add tag');
    find('.lex-board').textContent = title;
    find('.lex-close').onclick = find('.lex-cancel').onclick = close;
    find('.lex-change').onclick = () => { close(); onCatalog(); };
    dialog.oncancel = e => { if (busy) e.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    const filters = find('.lex-filters');
    filters.setAttribute('aria-label', t('添加时的取舍', 'How to use this tag'));
    const tabs = new Map();
    for (const key of ['take','avoid']) {
      const tab = button('lex-tab', '', () => {
        mode = key;
        refresh();
      });
      tabs.set(key, tab);
      filters.append(tab);
    }
    function help(word) {
      if (!error.hidden) return;
      const guide = word && aspectGuide(word, contexts);
      if (guide) {
        caption.replaceChildren(element('strong', '', aspectLabel(word)), document.createTextNode(guide.instruction));
      } else {
        caption.textContent = t('点选后，' + subject + '会' + (mode === 'take' ? t('借用', 'Take') : t('避开', 'Avoid')) + '这个方面。画板常用标签保持不变。',
          'Choose a tag to ' + mode + ' for this ' + (isCard ? 'image' : 'group') + ' only. Board favorites stay the same.');
      }
      caption.scrollTop = 0;
    }
    function problem(message) {
      error.hidden = !message;
      caption.hidden = !!message;
      error.textContent = message || '';
    }

    async function commit(type, fields) {
      if (busy) return;
      busy = true;
      problem('');
      dialog.setAttribute('aria-busy', 'true');
      const controls = [...dialog.querySelectorAll('button:enabled,input:enabled')];
      for (const el of controls) el.disabled = true;
      try {
        await mutate(type, fields);
        dialog.close();
      } catch (err) {
        for (const el of controls) el.disabled = false;
        problem(err.message);
      } finally {
        busy = false;
        dialog.removeAttribute('aria-busy');
      }
    }

    function chooseWord(word) {
      if (decisions.get(word) === mode) return close();
      return commit('decision.set', { kind, id, aspect: word, mode, custom: !isPreset(word) });
    }
    function build() {
      entries.clear();
      const sections = groupedAspects([...allAspects, ...custom]);
      list.replaceChildren(...sections.map(({ name, short, aspects }) => {
        const row = element('div', 'lex-row');
        const heading = element('h4', '', name);
        const words = element('div', 'lex-row-words');
        row.append(heading, words);
        for (const word of aspects) {
          const label = aspectLabel(word);
          const btn = button('lex-word', '', () => chooseWord(word));
          btn.append(element('span', '', label));
          btn.dataset.word = word;
          btn.onpointerenter = btn.onfocus = () => help(word);
          const marked = decisions.get(word);
          if (marked) {
            btn.dataset.mark = marked;
            btn.title = marked === 'take' ? t('已借用', 'Marked Take') : t('已避开', 'Marked Avoid');
            btn.setAttribute('aria-description', btn.title);
          }
          entries.set(word, { button:btn, match:[label, word, short, name].join(' ').toLowerCase() });
          words.append(btn);
        }
        return row;
      }));
    }
    function filter() {
      const term = search.value.trim().toLowerCase();
      let found = 0;
      for (const entry of entries.values()) {
        entry.button.hidden = !entry.match.includes(term);
        if (!entry.button.hidden) found++;
      }
      for (const row of list.children) row.hidden = !row.querySelector('button:not([hidden])');
      find('.lex-empty').hidden = !!found;
      find('.lex-empty').textContent = t('没有匹配的标签', 'No matching tags');
      if (!found && term && search.value.trim().length <= 500) {
        const word = search.value.trim();
        find('.lex-empty').append(button('lex-create', t('＋ 创建「', '＋ Create “') + word + t('」', '”'), () => create(word)));
      }
    }
    function refresh() {
      for (const [key, tab] of tabs) {
        tab.setAttribute('aria-pressed', String(key === mode));
        tab.textContent = key === 'take' ? t('借用', 'Take') : t('避开', 'Avoid');
      }
      for (const [word, { button: btn }] of entries) {
        btn.setAttribute('aria-label', (mode === 'take' ? t('借用', 'Take') : t('避开', 'Avoid')) + t('「', ' “') + aspectLabel(word) + t('」', '”'));
      }
      add.textContent = mode === 'take' ? t('＋ 借用', '＋ Take') : t('＋ 避开', '＋ Avoid');
      filter();
      help();
    }
    function create(input) {
      const name = input.trim();
      if (!name) { field.focus(); return; }
      const word = [...entries.keys()].find(w => aspectLabel(w) === name) ?? resolveAspectInput({}, name);
      chooseWord(word);
    }
    search.oninput = () => { filter(); find('.lex-lines').scrollTop = 0; };
    form.onsubmit = e => { e.preventDefault(); create(field.value); };
    beforeOpen();
    build();
    refresh();
    document.body.append(dialog);
    dialog.showModal();
    search.focus({preventScroll:true});
  }
  return { open };
}
