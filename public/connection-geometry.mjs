// A connector only occupies the open gap between two sheets. Positions stay in board units.
const axes = {
  horizontal: { along: 'x', size: 'w', across: 'y', span: 'h' },
  vertical: { along: 'y', size: 'h', across: 'x', span: 'w' },
};

function center(rect, key, size) { return rect[key] + rect[size] / 2; }

function facingPoint(rect, peer, axis, sign) {
  const { along, size, across, span } = axis;
  const mid = center(rect, across, span);
  const offset = (center(peer, across, span) - mid) / rect[span];
  return {
    [along]: rect[along] + (sign > 0 ? rect[size] : 0),
    [across]: mid + .34 * rect[span] * Math.tanh(offset),
  };
}

// Fraction of a straight annotation line covered by a sheet, clipped on each axis.
function coveredFraction(start, end, sheet) {
  let enter = 0, exit = 1;
  for (const { along, size } of Object.values(axes)) {
    const from = start[along], delta = end[along] - from;
    const min = sheet[along], max = min + sheet[size];
    if (delta === 0) {
      if (from <= min || from >= max) return 0;
      continue;
    }
    const t1 = (min - from) / delta, t2 = (max - from) / delta;
    enter = Math.max(enter, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    if (exit <= enter) return 0;
  }
  return exit - enter;
}

function facingRoute(parent, child, sheets) {
  let best;
  for (const axis of Object.values(axes)) {
    const { along, size, across } = axis;
    const sign = center(child, along, size) > center(parent, along, size) ? 1 : -1;
    const start = facingPoint(parent, child, axis, sign);
    const end = facingPoint(child, parent, axis, -sign);
    const gap = (end[along] - start[along]) * sign;
    if (gap <= 0) continue;
    const distance = Math.hypot(gap, end[across] - start[across]);
    let covered = 0;
    // Prefer the open face of a row/column over the narrow slot between neighbors.
    let clearance = gap;
    for (const r of sheets) {
      if (r === parent || r === child) continue;
      covered += coveredFraction(start, end, r);
      if (end[across] < r[across] || end[across] > r[across] + r[axis.span]) continue;
      const space = sign > 0 ? end[along] - r[along] - r[size] : r[along] - end[along];
      if (space >= 0) clearance = Math.min(clearance, space);
    }
    const crowding = Math.max(0, Math.min(gap, child[size] * .65) - clearance);
    const score = covered * distance * 20 + distance + .35 * (distance - gap) + 2 * crowding;
    if (!best || score < best.score) best = { parent, child, start, end, sign, axis, score };
  }
  return best;
}

// The control point is displaced by twice the intended bow: the quadratic
// reaches exactly half that displacement at its midpoint.
function pencilPath({ parent, child, start, end, axis }, sheets) {
  const { along, across, span } = axis;
  const dx = end.x - start.x, dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const nx = -dy / distance, ny = dx / distance;
  const midX = start.x + dx / 2, midY = start.y + dy / 2;
  const run = end[along] - start[along], rise = end[across] - start[across];
  const lean = along === 'x' ? 1 : Math.tanh(.6 + rise / (parent[span] * .5));
  const side = Math.sign(lean * (along === 'x' ? ny : nx));
  let bow = Math.abs(lean) * Math.min(62, .07 * distance, .14 * Math.abs(run));

  // The gap on any separating axis bounds the distance to that sheet from
  // below. Ease the bow flat in tight spaces, including around a sheet corner.
  for (const sheet of sheets) {
    if (sheet === parent || sheet === child) continue;
    const sx = sheet.x + sheet.w / 2 - midX, sy = sheet.y + sheet.h / 2 - midY;
    const gapX = Math.abs(sx) - (Math.abs(dx) + sheet.w) / 2;
    const gapY = Math.abs(sy) - (Math.abs(dy) + sheet.h) / 2;
    const gapNormal = Math.abs(sx * nx + sy * ny) - (sheet.w * Math.abs(nx) + sheet.h * Math.abs(ny)) / 2;
    bow = Math.min(bow, Math.max(0, Math.max(gapX, gapY, gapNormal) - 2));
  }
  return `M ${start.x} ${start.y} Q ${midX + nx * side * bow * 2} ${midY + ny * side * bow * 2} ${end.x} ${end.y}`;
}

export function connectionRoutes(sheets) {
  const byId = new Map(sheets.map(sheet => [sheet.id, sheet]));
  const sides = new Map();
  for (const child of sheets) {
    const parent = byId.get(child.parentId);
    if (!parent) continue;
    const route = facingRoute(parent, child, sheets);
    if (!route) continue;
    const side = JSON.stringify([parent.id, route.axis.along, route.sign]);
    if (!sides.has(side)) sides.set(side, []);
    sides.get(side).push(route);
  }
  const routes = [];
  for (const siblings of sides.values()) {
    const { parent, axis } = siblings[0];
    const { across, span } = axis;
    siblings.sort((a, b) => a.end[across] - b.end[across]);
    siblings.forEach((route, index) => {
      const { child, start, end } = route;
      if (siblings.length > 1) {
        const slot = parent[across] + parent[span] * (.17 + .66 * index / (siblings.length - 1));
        start[across] = .48 * start[across] + .52 * slot;
      }
      routes.push({ parentId: parent.id, childId: child.id, start, end,
        d: pencilPath(route, sheets) });
    });
  }
  return routes;
}

// First empty position along one side of the parent. Project the rectangles
// onto the outward axis so left/up placements use the same interval scan.
function freeDistance(frame, axis, sign, sheets) {
  const margin = 52;
  const { along, size, across, span } = axis;
  const near = rect => sign > 0 ? rect[along] : -rect[along] - rect[size];
  const lane = sheets.filter(rect =>
    frame[across] < rect[across] + rect[span] + margin &&
    frame[across] + frame[span] + margin > rect[across]);
  lane.sort((a, b) => near(a) - near(b));
  const origin = near(frame);
  let position = origin;
  for (const rect of lane) {
    const start = near(rect);
    if (position + frame[size] + margin <= start) break;
    position = Math.max(position, Math.ceil(start + rect[size] + margin));
  }
  return position - origin;
}

export function placeChildNear(parent, size, sheets) {
  const gap = 96;
  const { w, h } = size;
  const places = [
    [axes.horizontal, 1, parent.x + parent.w + gap, parent.y + parent.h * .36 - h / 2],
    [axes.vertical, 1, parent.x + parent.w * .65 - w / 2, parent.y + parent.h + gap],
    [axes.horizontal, -1, parent.x - w - gap, parent.y + parent.h * .64 - h / 2],
    [axes.vertical, -1, parent.x + parent.w * .33 - w / 2, parent.y - h - gap],
  ];
  let best, shortest = Infinity;
  for (const [axis, sign, x, y] of places) {
    const frame = { x: Math.round(x), y: Math.round(y), w, h };
    const push = freeDistance(frame, axis, sign, sheets);
    if (!push) return frame;
    if (push < shortest) {
      shortest = push;
      frame[axis.along] += sign * push;
      best = frame;
    }
  }
  return best;
}

// Center the near edge of a new sheet on the drop, including drops above and to the left.
export function childAt(point, parent, size) {
  let x = point.x - size.w / 2, y = point.y - size.h / 2;
  if (parent) {
    const dx = (point.x - center(parent, 'x', 'w')) / parent.w;
    const dy = (point.y - center(parent, 'y', 'h')) / parent.h;
    if (Math.abs(dx) > Math.abs(dy)) x = point.x - (dx < 0 ? size.w : 0);
    else y = point.y - (dy < 0 ? size.h : 0);
  }
  return { x: Math.round(x), y: Math.round(y), ...size };
}
