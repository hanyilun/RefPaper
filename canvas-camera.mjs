// Existing archives record the camera relative to the former fixed sidebar.
// The current paper positions deliberately have no bearing on this offset.
export function archiveOrigin(width) {
  const [min, ratio, max] = width <= 700 ? [133, .34, 192] :
    width <= 950 ? [190, .25, 240] : [250, .20, 322];
  return Math.round(Math.min(max, Math.max(min, width * ratio)));
}

// A view saved on a large display may put every reference beyond a small
// window. Never write a temporary fit back to the archive on page load.
export function visibleArchiveView(saved, origin, width, height, groups) {
  if (!saved) return null;
  const {x, y, zoom} = {...saved, x:saved.x + origin};
  if (groups.length && !groups.some(p =>
    x + p.x * zoom < width && x + (p.x + p.w) * zoom > 0 &&
    y + p.y * zoom < height && y + (p.y + p.h) * zoom > 0
  )) return null;
  return {x,y,zoom};
}

export function cameraFrame(width, height, workspace) {
  const rect = workspace?.width > 0 && workspace.height > 0 ? workspace : { x:0, y:0, width, height };
  const { x, y, width:w, height:h } = rect;
  return { left:x, top:y, right:x + w, bottom:y + h, width:w, height:h, cx:x + w / 2, cy:y + h / 2 };
}

export const MIN_ZOOM = .18;
export function frameCamera(frame, box, { maxZoom = 1.35, marginX = 32, marginY = 36 } = {}) {
  const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, (frame.width - marginX * 2) / box.w,
    (frame.height - marginY * 2) / box.h));
  return {
    zoom,
    x: frame.cx - (box.x + box.w / 2) * zoom,
    y: frame.cy - (box.y + box.h / 2) * zoom,
  };
}
