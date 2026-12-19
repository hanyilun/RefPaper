// Find contiguous rows with a common height, preserving the original image ratios.
// Bound each search so a large board remains cheap to reflow.
export function proofRows(ratios, width, gap) {
  if (width <= 1) return [];
  const target = Math.min(330, Math.max(172, width / 5.5));
  const costs = Array(ratios.length + 1).fill(Infinity);
  const rows = [];
  costs[ratios.length] = 0;
  for (let start = ratios.length - 1; start >= 0; start--) {
    let sum = 0;
    for (let end = start; end < Math.min(start + 16, ratios.length); end++) {
      sum += ratios[end];
      const room = width - (end - start) * gap - 1;
      if (room <= 0) break;
      const h = room / sum;
      if (end > start && h < 118) break;
      const penalty = Math.log(h / target) ** 2;
      const singleRow = start === 0 && end === ratios.length - 1;
      const cost = costs[end + 1] + (singleRow && h > target ? 0 : penalty);
      if (cost < costs[start]) {
        costs[start] = cost;
        rows[start] = { count: end - start + 1, height: Math.min(h, target * 1.55) };
      }
    }
  }
  const result = [];
  for (let i = 0; i < ratios.length; i += rows[i].count) result.push(rows[i]);
  return result;
}
