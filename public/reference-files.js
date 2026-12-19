import { t } from './i18n.js';

function imageName(asset) {
  return (
    (asset.name || '').replace(/\.(?:png|jpe?g|webp|gif|avif|bmp|svg|ico)$/i, '').trim() || t('参考图', 'Reference')
  );
}

// The light table sorts and deduplicates by number, independent of the local label.
export function referenceNumbers(cards) {
  const numbers = new Map();
  for (const card of cards) {
    if (!numbers.has(card.assetId)) numbers.set(card.assetId, numbers.size + 1);
  }
  return numbers;
}

export function referenceLabel(number) {
  return t('图 ', 'Ref ') + number;
}

export function referenceLabels(cards) {
  const labels = new Map();
  for (const [id, number] of referenceNumbers(cards)) labels.set(id, referenceLabel(number));
  return labels;
}

// An image number follows the original. A shared note links placements,
// including two different uses of the same original on a single sheet.
export function annotationLabels(cards, pools, labels = referenceLabels(cards)) {
  const groups = new Map(pools.map(p => [p.id, p.title || t('未命名组', 'Untitled group')]));
  const totals = new Map(), seen = new Map(), result = new Map();
  for (const c of cards) totals.set(c.assetId, (totals.get(c.assetId) ?? 0) + 1);
  for (const c of cards) {
    const n = (seen.get(c.assetId) ?? 0) + 1;
    seen.set(c.assetId, n);
    const label = labels.get(c.assetId);
    const suffix = totals.get(c.assetId) > 1 ? ' / ' + n : '';
    result.set(c.id, { label: label + suffix, title: label + suffix + ' · ' + groups.get(c.poolId) });
  }
  return result;
}

export function captionFor(name, referenceLabel = '') {
  // Keep the stored title intact for search, hover and export. A placed print
  // needs only one number, even when a site supplies an automatic title.
  if (/^[\da-f]{32,64}(?:\.\w+)?$/i.test(name)) return referenceLabel;
  if (referenceLabel && /^(?:Pinterest 参考 \d+|未命名 Pin 图页面)$/i.test(name)) return referenceLabel;
  const pin = name.match(/^(.+?)\s+Pin 图页面$/i);
  if (!pin) return name;
  return pin[1].replace(/^"(.+)"$/, '$1').replace(/\s+\|\s+\d{12,}$/, '');
}

export function sourceFiles(board) {
  const assets = new Map(board.assets.map((asset) => [asset.id, asset]));
  const files = new Map();
  // A reference number follows the first use on the board, independent of library order.
  for (const [assetId, label] of referenceLabels(board.cards)) {
    const asset = assets.get(assetId);
    if (!asset) throw new Error(t('部分卡片缺少原图，无法生成完整资料包。', 'Some originals are missing. Restore the files before exporting.'));
    const extension = asset.format || asset.url.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase() || 'img';
    const stem =
      Array.from(imageName(asset).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_'))
        .slice(0, 64)
        .join('')
        .replace(/[ .]+$/g, '') || t('参考图', 'Reference');
    const name = 'images/' + label + '-' + stem + '.' + extension;
    files.set(asset.id, { asset, label, name });
  }
  return files;
}
