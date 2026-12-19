import { cardFooterHeight, cardFrameLeft, cardFrameWidth, cardMarkLayout, modelMetrics, tagPanelMetrics, POOL_PADDING } from './pool-layout.mjs';

// Leave one line of breathing space for the first choices. It is not part
// of the hit area and does not change the position of manually placed prints.
function slotHeight(card) {
  const extra = cardMarkLayout(card, modelMetrics).height ? 0 : tagPanelMetrics.rowHeight + tagPanelMetrics.bottom;
  return card.h + cardFooterHeight(card, modelMetrics) + extra;
}

// Try available space in reading order. When a row is full, another slot can
// first open just below an existing card, including all of its notes and tags.
function freeSpace(pool, cards, width, height) {
  const gap = POOL_PADDING;
  const occupied = cards.map(card => ({
    left: cardFrameLeft(card),
    right: cardFrameLeft(card) + cardFrameWidth(card),
    top: card.y,
    bottom: card.y + slotHeight(card),
  })).sort((a, b) => a.left - b.left);
  const rows = [...new Set([gap, ...occupied.map(r => r.bottom + gap)])].sort((a, b) => a - b);
  const rightLimit = Math.max(pool.w - gap, gap + width);
  for (const y of rows) {
    let x = gap;
    for (const r of occupied) {
      if (y >= r.bottom + gap || y + height + gap <= r.top) continue;
      if (x + width + gap <= r.left) break;
      x = Math.max(x, r.right + gap);
    }
    if (x + width <= rightLimit) return { x, y };
  }
}

export function positionImportedCards(pool, existing, cards, drop) {
  const columns = Math.ceil(Math.sqrt(cards.length));
  let left = 0, top = 0, width = 0, height = 0;
  for (const [index, card] of cards.entries()) {
    if (index && index % columns === 0) {
      left = 0;
      top = height + POOL_PADDING;
    }
    const frameWidth = cardFrameWidth(card);
    card.x = left + (frameWidth - card.w) / 2;
    card.y = top;
    width = Math.max(width, left + frameWidth);
    height = Math.max(height, top + slotHeight(card));
    left += frameWidth + POOL_PADDING;
  }
  // A deliberate drop anchors the first photograph, even over another card.
  const origin = drop ? { x: drop.x - cards[0].x, y: drop.y } : freeSpace(pool, existing, width, height);
  for (const card of cards) {
    card.x += origin.x;
    card.y += origin.y;
  }
}
