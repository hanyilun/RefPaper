// The saved width and height describe the photograph, including on a hand-sized card.
function fitPhoto(asset, maxWidth, maxHeight) {
  const scale = Math.min(1, maxWidth / asset.width, maxHeight / asset.height);
  return {
    w: Math.max(1, Math.round(asset.width * scale)),
    h: Math.max(1, Math.round(asset.height * scale)),
  };
}

export function initialPhotoSize(asset) {
  return fitPhoto(asset, asset.width < asset.height ? 240 : 340, 350);
}

// Keep a drag along either edge one-to-one. When the two axes pull in opposite
// directions, their changes cancel continuously instead of switching winners.
export function resizePhotoFromCorner(photo, dx, dy) {
  const fromHeight = dy * (photo.w / photo.h);
  const grow = Math.max(0, dx, fromHeight);
  const shrink = Math.min(0, dx, fromHeight);
  const w = Math.max(32, Math.round((photo.w + grow + shrink) * 100) / 100);
  return { w, h: (w / photo.w) * photo.h };
}

export function hasLegacyPhotoSize(card, asset) {
  if (!(asset?.width > 0 && asset?.height > 0)) return false;
  const previous = fitPhoto(asset, 215, 150);
  return card.w === previous.w && card.h === previous.h;
}
