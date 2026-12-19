import { cardFooterHeight, cardFrameLeft, cardFrameWidth, modelMetrics } from './pool-layout.mjs';
import { hasLegacyPhotoSize, initialPhotoSize } from './photo-size.mjs';

export const PHOTO_SIZING_VERSION = 2;

function bounds(card) {
  const left = cardFrameLeft(card);
  return { left, right: left + cardFrameWidth(card), top: card.y,
    bottom: card.y + card.h + cardFooterHeight(card, modelMetrics) };
}

// A negative distance means the two frames overlap in both dimensions.
function separation(a, b) {
  return Math.max(b.left - a.right, a.left - b.right, b.top - a.bottom, a.top - b.bottom);
}

function enlarge(card, target, frames) {
  const original = frames.get(card);
  const neighbors = [];
  for (const [other, frame] of frames) {
    if (other === card) continue;
    const gap = separation(original, frame);
    if (gap >= 0) neighbors.push({ frame, gap: Math.min(12, gap) });
  }
  const center = card.x + card.w / 2;
  function candidate(fraction) {
    const w = Math.round(card.w + fraction * (target.w - card.w));
    const h = Math.round(card.h + fraction * (target.h - card.h));
    return { ...card, x: center - w / 2, w, h };
  }
  function fits(next) {
    const rect = bounds(next);
    return neighbors.every(n => separation(rect, n.frame) + 0.001 >= n.gap);
  }
  let next = candidate(1);
  if (!fits(next)) {
    // An existing collage may leave room for only part of the enlargement.
    let low = 0, high = 1;
    while ((high - low) * Math.max(target.w - card.w, target.h - card.h) >= 1) {
      const mid = (low + high) / 2;
      if (fits(candidate(mid))) low = mid;
      else high = mid;
    }
    next = candidate(low);
  }
  Object.assign(card, { x: next.x, w: next.w, h: next.h });
  frames.set(card, bounds(card));
}

export function upgradeDefaultPhotos(board) {
  if (board.photoSizingVersion >= PHOTO_SIZING_VERSION) return;
  const assets = new Map(board.assets.map(asset => [asset.id, asset]));
  const groups = new Map();
  for (const card of board.cards) {
    if (!groups.has(card.poolId)) groups.set(card.poolId, new Map());
    groups.get(card.poolId).set(card, bounds(card));
  }
  for (const frames of groups.values()) {
    for (const card of frames.keys()) {
      const asset = assets.get(card.assetId);
      if (!hasLegacyPhotoSize(card, asset)) continue;
      const target = initialPhotoSize(asset);
      if (target.w !== card.w || target.h !== card.h) enlarge(card, target, frames);
    }
  }
  board.photoSizingVersion = PHOTO_SIZING_VERSION;
}
