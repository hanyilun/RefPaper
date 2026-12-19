const paths = {
  import: '<path d="m3 8 1-4 13-2 .5 3M3 9h13v12H3zM15 14h7m-3.5-3.5v7"/><path d="m5 18 3-3 2 2 2-2"/>',
  'board-edit': '<path d="m3 5 10-2 1 5m-6 9-3 .6L3 5m7 4 11 1-1 11-11-1 1-11Z"/>',
  contact: '<path d="M3 4h7v7H3zm11 0h7v7h-7zM3 15h7v5H3zm11 0h7v5h-7z"/>',
  light: '<circle cx="10.5" cy="10.5" r="7"/><path d="m16 16 5 5M7 11a4 4 0 0 1 4-4"/>',
  download: '<path d="M12 3v11m-4-4 4 4 4-4M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
  marquee: '<rect x="3" y="4" width="18" height="16" rx="2" stroke-dasharray="3 3"/>',
  board: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 4v16m4-11h5m-5 4h3"/>',
  canvas:
    '<path d="M4 8V4h4m8 0h4v4m0 8v4h-4M8 20H4v-4"/><rect x="8" y="8" width="8" height="8" rx="1.5"/>',
  library: '<rect x="4" y="4" width="4" height="16" rx="1"/><path d="M11 4v16m3-15 3-1 4 15-3 1z"/>',
  sliders:
    '<path d="M3 7h6m5 0h7M3 17h10m5 0h3"/><circle cx="11.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  tune: '<path d="M4 6h16M4 12h11M4 18h7"/>',
  'panel-left': '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  'panel-right': '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M15 4v16"/>',
  drive: '<path d="m5 6-3 9v3a1 1 0 0 0 1 1h18a1 1 0 0 0 1-1v-3l-3-9zM3 15h18m-5 2h2"/>',
  cursor: '<path d="m5 3 13 10-6 .7-2.4 6.5z"/>',
  hand: '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-5a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v5c0 4.5-2.4 7-6.5 7-2.2 0-4.1-.8-6-3L4 13.5a1.5 1.5 0 0 1 2.3-1.9z"/>',
  image:
    '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="1.1"/><path d="m5 18 5-5 3 3 3-5 4 5"/>',
  'image-plus':
    '<path d="M9 4H3v5m0 6v5h6m6 0h6v-5m0-6V4h-6M8 12h8m-4-4v8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  fit: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>',
  branch:
    '<rect x="3" y="3" width="7" height="6" rx="1.5"/><rect x="14" y="15" width="7" height="6" rx="1.5"/><path d="M6.5 9v5a4 4 0 0 0 4 4H14"/>',
  book: '<path d="M3 5c3-1 6-1 9 1 3-2 6-2 9-1v13c-3-1-6-1-9 1-3-2-6-2-9-1zM12 6v13"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/>',
  frame: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m-6-6h18"/>',
  box: '<path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10"/>',
  tension: '<path d="m2 14 5-6 4 9 5-12 2 8h4"/>',
  pool: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18"/>',
  note: '<path d="M4 4h16v12l-4 4H4zM9 9h7m-7 4h5"/>',
  pencil: '<path d="m4 14.8 11-11a1.8 1.8 0 0 1 2.6 0l2.6 2.6a1.8 1.8 0 0 1 0 2.6l-11 11L3 21zM4 15l5 5M14 5l5 5M14 20.6q4.3-.85 7.4-.2"/>',
};
export function icon(key) {
  return (
    '<svg class="ic" aria-hidden="true" viewBox="0 0 24 24">' + (paths[key] || paths.pool) + '</svg>'
  );
}
export function installIcons(root = document) {
  for (const node of root.querySelectorAll('i[data-icon]')) node.outerHTML = icon(node.dataset.icon);
}
