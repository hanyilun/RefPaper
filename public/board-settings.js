export function bindBoardSettings({ fields, write, changed, onError }) {
  const draft = new Map();
  const composing = new Set();
  let timer, saving, failed = false;

  function render(settings) {
    for (const [key, field] of Object.entries(fields)) {
      field.disabled = false;
      const value = settings[key] ?? '';
      if (!draft.has(key) && !composing.has(key) && field.value !== value) field.value = value;
    }
  }

  function flush() {
    clearTimeout(timer);
    if (saving) return saving;
    if (!draft.size) return Promise.resolve();
    saving = (async () => {
      // A revision notification or an earlier acknowledgement may arrive while the user types.
      for (;;) {
        const entries = [...draft].filter(([key]) => !composing.has(key));
        if (!entries.length) return;
        const patch = Object.fromEntries(entries);
        await write(patch);
        for (const [key, value] of entries) {
          if (draft.get(key) === value) draft.delete(key);
        }
      }
    })().catch(error => {
      failed = true;
      throw error;
    }).finally(() => {
      saving = null;
      if (!draft.size) failed = false;
      changed();
    });
    return saving;
  }

  const saveSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => flush().catch(onError), 350);
  };
  for (const [key, field] of Object.entries(fields)) {
    field.addEventListener('compositionstart', () => composing.add(key));
    field.addEventListener('compositionend', () => {
      composing.delete(key);
      draft.set(key, field.value);
      saveSoon();
      changed();
    });
    field.addEventListener('input', () => {
      draft.set(key, field.value);
      failed = false;
      changed();
      if (!composing.has(key)) saveSoon();
    });
    field.addEventListener('blur', () => {
      composing.delete(key);
      flush().catch(onError);
    });
  }
  window.addEventListener('pagehide', () => {
    if (!draft.size) return;
    const data = JSON.stringify({ type: 'settings.patch', patch: Object.fromEntries(draft) });
    navigator.sendBeacon('api/op', new Blob([data], {type: 'application/json'}));
  });
  return { render, flush, get dirty() { return draft.size > 0; }, get failed() { return failed; } };
}
