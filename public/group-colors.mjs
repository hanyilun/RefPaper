const branchInks = ['slate', 'ochre', 'clay', 'lilac', 'olive'];
const rootColor = { level: 'root', tone: 'forest' };

// FNV-1a chooses a preferred ink. Older siblings take priority when inks collide.
function branchInk(id, counts) {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  let index = (hash >>> 0) % branchInks.length;
  const leastUsed = Math.min(...counts);
  while (counts[index] > leastUsed) index = (index + 1) % branchInks.length;
  counts[index]++;
  return branchInks[index];
}

export function groupColors(poolsById) {
  const colors = new Map();
  const children = new Map();
  const queue = [];
  for (const { id, parentId } of poolsById.values()) {
    if (poolsById.has(parentId)) {
      if (!children.has(parentId)) children.set(parentId, []);
      children.get(parentId).push(id);
    } else {
      colors.set(id, rootColor);
      queue.push(id);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i];
    const { level, tone } = colors.get(parent);
    const counts = level === 'root' ? Array(branchInks.length).fill(0) : null;
    for (const id of children.get(parent) || []) {
      colors.set(id, counts ? { level: 'branch', tone: branchInk(id, counts) } : { level: 'nested', tone });
      queue.push(id);
    }
  }
  // Malformed legacy loops have no root. Give their sheets a readable neutral treatment.
  for (const id of poolsById.keys()) if (!colors.has(id)) colors.set(id, rootColor);
  return colors;
}
