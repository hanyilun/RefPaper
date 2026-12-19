// Older annotations only recorded the pictures. Resolve them without rewriting the board.
export function noteOwner(board, note) {
  const parents = new Map(board.pools.map(pool => [pool.id, pool.parentId]));
  if (parents.has(note.poolId)) return note.poolId;
  const cards = new Map(board.cards.map(card => [card.id, card.poolId]));
  const paths = [];
  for (const id of Array.isArray(note.cardIds) ? note.cardIds : []) {
    const path = new Set();
    let pool = cards.get(id);
    while (parents.has(pool) && !path.has(pool)) {
      path.add(pool);
      pool = parents.get(pool);
    }
    if (path.size) paths.push(path);
  }
  if (!paths.length) return undefined;
  return [...paths[0]].find(id => paths.every(path => path.has(id))) ?? paths[0].values().next().value;
}

export function notesForGroup(board, poolId) {
  const notes = (board.annotations ?? []).filter(note =>
    typeof note?.text === 'string' && (note.poolId ?? noteOwner(board, note)) === poolId);
  if (!notes.length) return [];
  const ids = new Set(board.cards.map(card => card.id));
  return notes.flatMap(note => {
    const cardIds = [...new Set(Array.isArray(note.cardIds) ? note.cardIds : [])].filter(id => ids.has(id));
    if (!note.poolId && cardIds.length < 2) return [];
    return [{ ...note, cardIds }];
  });
}

export function adoptedNotesForGroup(board, poolId) {
  return notesForGroup(board, poolId).filter(note => note.adopted === true && note.text?.trim());
}
