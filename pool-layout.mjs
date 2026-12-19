import { aspectLabel, canonicalLabel, cardObservationTags, groupedAspects, objectAspects } from './lenses.js';
import { notesForGroup } from './group-notes.mjs';
import { isEnglish } from './i18n.js';

const localized = isEnglish && typeof document !== 'undefined';
// Both storage adapters use the same metrics, regardless of the UI language.
export const modelMetrics = Object.freeze({ label: 38, tagWidth: aspect => textWidth(canonicalLabel(aspect), 12) });
// Allow for serifs and wider Latin capitals in the English reader.
const displayMetrics = localized
  ? { label: 58, tagWidth: aspect => textWidth(aspectLabel(aspect), 13.5) + 3 }
  : modelMetrics;

export const POOL_HEADER = 86;
export const POOL_PADDING = 16;
export const POOL_TAG_HEADING = 20;
export const POOL_TAG_BOTTOM = 6;
export const CARD_CAPTION = 32;
export const tagPanelMetrics = Object.freeze({
  maxWidth: 600, inset: 8, top: 4, bottom: 6,
  columnGap: 4, rowGap: 2, rowHeight: 22, toolsGap: 6, toolsHeight: 24,
});

export function cardFrameWidth(card) { return Math.max(220, card.w); }
export function cardFrameLeft(card) { return card.x + (card.w - cardFrameWidth(card)) / 2; }
const splitAt = 754;
export function poolTagPanelWidth(width) {
  const inner = width - 2 * POOL_PADDING;
  return width < splitAt ? Math.min(inner, tagPanelMetrics.maxWidth) : Math.min(516, Math.max(412, Math.round(inner * .54)));
}

// CSS grid places buttons in source order. Use board-space width on both sides
// so camera zoom, browser rounding and font loading cannot change the row count.
export function aspectGridLayout(aspects, width, metrics = displayMetrics) {
  const m = tagPanelMetrics;
  const inner = Math.max(1, Math.min(width, m.maxWidth) - 2 * m.inset);
  const columns = Math.min(5, Math.max(3, Math.floor((inner + m.columnGap) / 80)));
  const track = (inner + m.columnGap) / columns;
  let used = 0, rows = 0;
  const spans = aspects.map(aspect => {
    const word = Math.ceil(metrics.tagWidth(aspect)) + 4;
    const span = Math.min(columns, Math.ceil((word + m.columnGap) / track));
    if (!rows || used + span > columns) {
      rows++;
      used = 0;
    }
    used += span;
    return span;
  });
  return { columns, rows, spans, free: columns - used };
}

// The selector has a margin for category names. Fit the same explicit lines
// that the selector draws. Closed cards keep their plain grid.
export function tagPanelLayout(tags, width, vocabulary, metrics = displayMetrics) {
  const groups = groupedAspects(objectAspects(tags, vocabulary));
  const m = tagPanelMetrics;
  const inner = Math.min(width, m.maxWidth) - 2 * m.inset;
  const gap = 16, label = metrics.label, space = 9;
  function flow(columns) {
    const limit = Math.max(1, Math.floor((inner - gap * (columns - 1)) / columns) - label);
    return groups.map(group => {
      const lines = [[]];
      let remaining = limit;
      for (const aspect of group.aspects) {
        const length = Math.min(limit, Math.ceil(metrics.tagWidth(aspect)) + 6);
        if (length > remaining) {
          lines.push([]);
          remaining = limit;
        }
        lines.at(-1).push({ aspect, length });
        remaining -= length + space;
      }
      return { ...group, lines };
    });
  }
  const count = sections => sections.reduce((n, group) => n + group.lines.length, 0);
  const full = flow(1);
  let columns = [full], rows = count(full);
  if (width >= 400 && groups.length > 1) {
    const compact = flow(2);
    const total = count(compact);
    let left = 0;
    for (let i = 1; i < compact.length; i++) {
      left += compact[i - 1].lines.length;
      const height = Math.max(left, total - left);
      if (height < rows) {
        rows = height;
        columns = [compact.slice(0, i), compact.slice(i)];
      }
    }
  }
  // With no favorites the user can still access the complete library.
  return { columns, rows, gap, label, space, height: tagPanelHeightForRows(rows || 1) };
}

export function tagPanelHeight(tags, width, vocabulary, metrics) {
  return tagPanelLayout(tags, width, vocabulary, metrics).height;
}

export function tagPanelHeightForRows(rows) {
  const m = tagPanelMetrics;
  return m.top + rows * m.rowHeight + Math.max(0, rows - 1) * m.rowGap +
    m.toolsGap + m.toolsHeight + m.bottom;
}

// A narrow sheet stacks the caption over the marks. Large collages keep
// a readable line length, even when the paper is several screens across.
export function poolFooterLayout(pool, width = pool.w, notes = [], vocabulary, metrics) {
  const split = width >= splitAt;
  const tags = poolTagPanelWidth(width);
  const gap = split ? 28 : 10;
  const description = Math.min(600, width - 2 * POOL_PADDING - (split ? tags + gap : 0));
  const tagHeight = POOL_TAG_HEADING + tagPanelHeight(pool.referenceTags ?? {}, tags, vocabulary, metrics);
  const textSpace = Math.max(1, description - 30);
  let body = 0;
  for (const note of notes) {
    const lines = note.text.split(/\r?\n/).reduce((n, line) =>
      n + Math.max(1, Math.ceil(textWidth(line, 17) / textSpace)), 0);
    body += 38 + 24 * lines;
    if (body >= 226) break;
  }
  const noteHeight = POOL_TAG_HEADING + (notes.length ? Math.min(body, 226) : 36);
  const height = (split ? Math.max(noteHeight, tagHeight) : noteHeight + gap + tagHeight) + POOL_TAG_BOTTOM;
  return { height, description, tags, gap, split, noteHeight };
}
export function poolFooterHeight(pool, width = pool.w, notes = [], vocabulary, metrics) {
  return poolFooterLayout(pool, width, notes, vocabulary, metrics).height;
}

const MAX_FOOTER_HEIGHT = 82;

// The canvas footer scrolls after 82px. Approximate wrapping without requiring a
// browser so that a note appended from the CLI can resize its pool immediately.
function textWidth(text, fontSize) {
  let width = 0;
  for (const char of text) {
    width += char.codePointAt(0) < 128 ? fontSize * 0.59 : fontSize;
  }
  return width;
}

export function noteHeight(card) {
  const notes = card.notes || [];
  const observations = cardObservationTags(card);
  if (!notes.length && !observations.length) return 0;
  const innerWidth = cardFrameWidth(card) - 20;
  let height = 11 + observations.length * 20;
  for (const note of notes) {
    const noteWidth = Math.max(1, innerWidth - (note.adopted ? 17 : 0));
    const lines = note.text.split(/\r?\n/).reduce((count, line) =>
      count + Math.max(1, Math.ceil(textWidth(line, 13) / noteWidth)), 0);
    height += 2 + 19 * lines;
    if (height >= MAX_FOOTER_HEIGHT) break;
  }
  return Math.min(MAX_FOOTER_HEIGHT, height);
}

// Only marks made on this particular print occupy permanent paper. The full
// chooser floats in screen space and never participates in fitting or hit tests.
export function cardMarkLayout(card, metrics) {
  const aspects = (card.decisions ?? [])
    .filter(({ mode }) => mode === 'take' || mode === 'avoid')
    .map(({ aspect }) => aspect);
  const { rows, columns, spans } = aspectGridLayout(aspects, cardFrameWidth(card), metrics);
  const m = tagPanelMetrics;
  const height = rows ? rows * m.rowHeight + (rows - 1) * m.rowGap + m.bottom : 0;
  return { aspects, columns, spans, height };
}

export function cardFooterHeight(card, metrics) {
  return CARD_CAPTION + cardMarkLayout(card, metrics).height + noteHeight(card);
}

export function manualFrame(pool) {
  return pool.base ?? { x: pool.x, y: pool.y, w: pool.w, h: pool.h };
}

// base is the last manually sized frame. Auto-expansion never moves that anchor.
// Card geometry in the result is rebased to the fitted pool so the artwork stays
// in the same world-space position when a left or top edge moves.
export function fitPool(pool, cards, notes = [], vocabulary, metrics) {
  const base = manualFrame(pool);
  let left = base.x, top = base.y, right = left + Math.max(250, base.w);
  let contentBottom = top + POOL_HEADER + 52;
  for (const card of cards) {
    const x = pool.x + cardFrameLeft(card), y = pool.y + card.y;
    left = Math.min(left, x - POOL_PADDING);
    top = Math.min(top, y - POOL_PADDING);
    right = Math.max(right, x + cardFrameWidth(card) + POOL_PADDING);
    contentBottom = Math.max(contentBottom, y + POOL_HEADER + card.h + cardFooterHeight(card, metrics) + POOL_PADDING);
  }
  // Reserve a separate footer after fitting the collage. Its rows depend on the
  // final width, while every card stays anchored to the original header.
  const width = right - left;
  const bottom = Math.max(base.y + base.h, contentBottom + poolFooterHeight(pool, width, notes, vocabulary, metrics) + 2);
  const dx = pool.x - left, dy = pool.y - top;
  return {
    pool: { ...pool, base, x: left, y: top, w: width, h: bottom - top },
    cards: dx || dy ? cards.map(card => ({ ...card, x: card.x + dx, y: card.y + dy })) : cards,
  };
}

// Localized labels may need an extra row. Leave the saved frame, all image
// coordinates and manual resize anchors in the board's original space.
export function layoutForDisplay(board) {
  if (!localized) return board;
  const byGroup = new Map();
  for (const card of board.cards) {
    if (!byGroup.has(card.poolId)) byGroup.set(card.poolId, []);
    byGroup.get(card.poolId).push(card);
  }
  const pools = board.pools.map(pool => {
    const fitted = fitPool(pool, byGroup.get(pool.id) ?? [], notesForGroup(board, pool.id), board.vocabulary).pool;
    return fitted.h > pool.h ? { ...pool, h: fitted.h } : pool;
  });
  return { ...board, pools };
}
