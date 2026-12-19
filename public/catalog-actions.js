import { t } from './i18n.js';
import { vocabularyDraft } from './vocabulary-editor.js';
import { commonAspects, vocabularyOf } from './lenses.js';
import { contextPresets } from './vocabulary.js';

export const contexts = [{ name:'通用', aspects:commonAspects, instruction:t('回到常用的基础维度，不限定创作语境。', 'Start with the core tags across disciplines.') }, ...contextPresets];

export function toggleContext(current, name) {
  if (name === '通用') return [];
  return current.includes(name) ? current.filter(value => value !== name) : [...current, name];
}

export function recommendationCounts(names) {
  const counts = new Map();
  for (const context of contexts) {
    if (!(names.length ? names : ['通用']).includes(context.name)) continue;
    for (const word of context.aspects) counts.set(word, (counts.get(word) || 0) + 1);
  }
  return counts;
}

export function markedWords(board) {
  const marked = new Set();
  const include = source => {
    for (const d of source?.decisions ?? []) {
      if (d.mode === 'take' || d.mode === 'avoid') marked.add(d.aspect);
    }
  };
  board.pools.forEach(pool => include(pool.referenceTags));
  board.cards.forEach(include);
  return marked;
}

// Serialize only vocabulary edits. A board revision from a note or camera move
// never invalidates undo. Another tab's vocabulary edit does.
export function createCatalogActions({ getBoard, mutate, changed }) {
  let draft, pending = false, tail = Promise.resolve();
  const history = [];
  const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
  function sync() {
    if (pending || !getBoard()) return;
    const current = vocabularyOf(getBoard());
    if (!draft || !same(current, draft.value)) {
      draft = vocabularyDraft(current);
      history.length = 0;
    }
  }
  async function perform(edit) {
    sync();
    if (!edit && !history.length) return;
    const next = edit ? draft.fork() : history.at(-1);
    if (edit) edit(next);
    if (same(draft.value, next.value)) { draft = next; return; }
    pending = true;
    try {
      await mutate('vocabulary.set', { previous:draft.value, vocabulary:next.value });
      if (edit) {
        history.push(draft);
        if (history.length > 20) history.shift();
      } else history.pop();
      draft = next;
    } finally {
      pending = false;
      sync();
      changed();
    }
  }
  function enqueue(edit) {
    const task = tail.then(() => perform(edit));
    tail = task.catch(() => {});
    return task;
  }
  return {
    sync,
    flush: () => tail,
    get canUndo() { return !!history.length; },
    choose: name => enqueue(d => d.choose(toggleContext(d.value.contexts, name))),
    preview(name) {
      const next = draft.fork();
      next.choose(toggleContext(next.value.contexts, name));
      return next.value.favorites;
    },
    toggle: word => enqueue(d => d.set(word, !d.value.favorites.includes(word))),
    pin: word => enqueue(d => { if (!d.value.favorites.includes(word)) d.set(word, true); }),
    restore: () => enqueue(d => d.restore()),
    clear: () => enqueue(d => d.clear()),
    undo: () => enqueue(null),
  };
}
