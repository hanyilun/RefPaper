import { browserMode } from './runtime.js';
import { errorMessage } from './error-messages.js';
import { t } from './i18n.js';
import { isPinterestImageUrl, isPinterestShortUrl, pinterestPinId } from './pinterest-url.js';
import { cleanPinterestTitle } from './pinterest-name.js';

function webUrl(raw, base) {
  if (!raw?.trim()) return;
  try {
    const value = raw.trim();
    const url = new URL(value.startsWith('//') ? 'https:' + value : value, base);
    if (url.protocol === 'http:' || url.protocol === 'https:' || /^data:image\//i.test(url.href)) return url;
  } catch { /* A drag may contain a filename or a caption instead of a URL. */ }
}

function pinLink(url) {
  return url && (pinterestPinId(url) || isPinterestShortUrl(url));
}

function samePin(left, right) {
  if (!left || !right) return false;
  const id = pinterestPinId(left);
  return left.href === right.href || Boolean(id && id === pinterestPinId(right));
}

function srcsetUrls(set) {
  // Pinterest uses either density (1x, 2x) or width descriptors.
  if (!set || set.includes('data:')) return [];
  return set.split(',').map(entry => {
    const [url, descriptor] = entry.trim().split(/\s+/);
    return { url, size: parseFloat(descriptor) || 1 };
  }).sort((a, b) => b.size - a.size).map(entry => entry.url);
}

function imageUrls(img, base) {
  const fromSet = srcsetUrls(img.getAttribute('srcset') || img.getAttribute('data-srcset'));
  const picture = img.closest('picture');
  for (const source of picture?.querySelectorAll('source[srcset]') ?? []) {
    fromSet.push(...srcsetUrls(source.getAttribute('srcset')));
  }
  const raw = [...fromSet, img.getAttribute('data-src'), img.getAttribute('src')];
  return raw.map(value => webUrl(value, base)).filter(Boolean);
}

function pinPhoto(url) {
  // Grid cards may also contain the pinner's square, cropped profile picture.
  return isPinterestImageUrl(url) && !/^\/(\d+)x\1_RS(?:_[a-z\d]+)*\//i.test(url.pathname);
}

function photoKey(url) {
  return url.pathname.replace(/^\/(?:originals|\d+x(?:\d+)?(?:_[\w-]+)*)\//i, '/')
    .replace(/\.(?:avif|gif|jpe?g|png|webp)$/i, '');
}

// A drop event's data may be cleared by the browser as soon as the handler returns.
export function captureTransfer(input, { preferFiles = false } = {}) {
  if (Array.isArray(input) || (typeof FileList !== 'undefined' && input instanceof FileList)) return { files: Array.from(input) };
  const entries = Array.from(input?.files ?? []);
  if (!entries.length) {
    for (const item of input?.items ?? []) {
      const file = item.kind === 'file' && item.getAsFile();
      if (file) entries.push(file);
    }
  }
  const files = entries.filter(
    (f) => f.type.startsWith('image/') || /\.(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/i.test(f.name)
  );
  const assetId = input?.getData('application/x-mdb-asset');
  if (assetId || files.length > 1 || (preferFiles && files.length)) return { assetId, files };
  const read = type => input?.getData(type)?.trim() || '';
  const download = /^image\/[^:]+:[^:]*:(https?:\/\/.+)$/i.exec(read('DownloadURL'));
  const [mozUrl, mozTitle] = read('text/x-moz-url').split(/\r?\n/);
  const transferUrls = [
    ...read('text/uri-list').split(/\r?\n/).filter(line => line && !line.startsWith('#')),
    read('text/x-moz-url-data'), mozUrl,
    read('text/plain').split(/\r?\n/)[0], download?.[1],
  ].map(raw => webUrl(raw)).filter(Boolean);
  const html = read('text/html');
  let root;
  if (html) {
    const fragment = document.createElement('template');
    fragment.innerHTML = html;
    root = fragment.content;
  }
  const base = webUrl(root?.querySelector('base[href]')?.getAttribute('href')) ?? transferUrls.find(pinLink)
    ?? transferUrls.find(url => /^https?:$/.test(url.protocol) && !isPinterestImageUrl(url));
  const anchors = new Map();
  for (const anchor of root?.querySelectorAll('a[href]') ?? []) {
    const href = anchor.getAttribute('href').trim();
    const link = webUrl(href, base ?? (/^\/pin\//.test(href) ? 'https://www.pinterest.com' : undefined));
    if (pinLink(link)) anchors.set(anchor, link);
  }
  const transferPin = transferUrls.find(pinLink);
  const byPin = new Map();
  for (const link of anchors.values()) byPin.set(pinterestPinId(link) || link.href, link);
  const onlyPin = byPin.size === 1 ? byPin.values().next().value : undefined;
  const pin = transferPin ?? onlyPin;
  const images = Array.from(root?.querySelectorAll('img') ?? []);
  const pinPayload = (photoUrls, img, page) => {
    const choices = [...new Set(photoUrls.filter(url => url && pinPhoto(url)).map(url => url.href))].slice(0, 3);
    if (page) choices.push(page.href);
    let anchor = img?.closest('a[href]');
    if (!samePin(anchors.get(anchor), page)) {
      anchor = undefined;
      if (page && (samePin(transferPin, page) || !img || images.length === 1)) {
        const matches = [...anchors].filter(([, link]) => samePin(link, page));
        if (matches.length === 1) anchor = matches[0][0];
      }
    }
    const mozSource = webUrl(mozUrl);
    const matchesMoz = samePin(mozSource, page) || (mozSource && pinPhoto(mozSource) &&
      photoUrls.some(url => url && photoKey(url) === photoKey(mozSource)));
    const name = [img?.getAttribute('title'), anchor?.getAttribute('title'), anchor?.getAttribute('aria-label'),
      matchesMoz ? mozTitle : '', img?.getAttribute('alt')].map(cleanPinterestTitle).find(Boolean);
    return { url: choices[0], fallbackUrls: choices.slice(1), name, fallbackFile: files[0] };
  };
  const direct = transferUrls.find(pinPhoto);
  if (direct) {
    // The browser's drag URL identifies the photo even if the HTML contains a
    // whole grid. Only take higher resolutions of that same file.
    const key = photoKey(direct);
    for (const img of images) {
      const urls = imageUrls(img, base).filter(url => pinPhoto(url) && photoKey(url) === key);
      if (urls.length) {
        const enclosingPin = anchors.get(img.closest('a[href]'));
        if (transferPin && enclosingPin && !samePin(transferPin, enclosingPin)) continue;
        return pinPayload([urls[0], urls[1], direct, ...urls], img, transferPin ?? enclosingPin ?? onlyPin);
      }
    }
    return pinPayload([direct], undefined, transferPin ?? (images.length ? undefined : onlyPin));
  }
  if (pin) {
    // A Pinterest overlay can be a sibling of its photo. Only accept an
    // unwrapped photo when the fragment points to a single, unambiguous pin.
    const matchesPin = link => samePin(link, pin);
    const singlePin = [...anchors.values()].every(matchesPin);
    const linked = new Map(), unwrapped = new Map();
    for (const img of images) {
      const wrapper = img.closest('a[href]');
      if (wrapper ? !anchors.has(wrapper) || !matchesPin(anchors.get(wrapper)) : !singlePin) continue;
      const urls = imageUrls(img, pin).filter(pinPhoto);
      if (!urls.length) continue;
      (wrapper ? linked : unwrapped).set(photoKey(urls[0]), { img, urls });
    }
    const matches = linked.size ? linked : unwrapped;
    if (matches.size !== 1) return pinPayload([], undefined, pin);
    const [{ img, urls }] = matches.values();
    const key = photoKey(urls[0]);
    return pinPayload(urls.filter(url => photoKey(url) === key), img, pin);
  }
  if (byPin.size > 1) return { files };
  const image = images[0];
  const src = webUrl(image?.getAttribute('src'), base);
  const variants = image ? imageUrls(image, base) : [];
  const cdn = variants.find(pinPhoto);
  if (cdn) return pinPayload(variants.filter(url => pinPhoto(url) && photoKey(url) === photoKey(cdn)), image);
  if (files.length) return { files };
  const primary = src ?? variants[0] ?? transferUrls[0];
  return { url: primary?.href, name: image?.getAttribute('alt')?.trim() };
}

async function responseBlob(response) {
  if (!response.ok)
    throw new Error(
      errorMessage((await response.json().catch(() => ({}))).error) || t('这个网站没有提供图片文件，请复制图片后粘贴。', 'No image found. Copy the image and paste it here.')
    );
  return response.blob();
}
export function asDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(t('读取图片失败', 'Could not read the image.')));
    reader.readAsDataURL(blob);
  });
}
async function dimensions(blob) {
  const objectURL = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = objectURL;
    await img.decode();
    return { width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    throw new Error(t('无法读取这张图片，请复制图片后粘贴，或选择本地图片。', 'Could not load this image. Try pasting it or choosing a local file.'));
  } finally {
    URL.revokeObjectURL(objectURL);
  }
}
async function imageData(blob) {
  if (blob.size > 32 * 1024 * 1024) throw new Error(t('单张图片需要小于 32 MB。', 'Choose an image under 32 MB.'));
  if (browserMode) return { blob, ...await dimensions(blob) };
  const [dataUrl, size] = await Promise.all([asDataURL(blob), dimensions(blob)]);
  return { dataUrl, ...size };
}
export async function importBlob(blob, name, source, post) {
  return post('api/assets', { name: name || (source ? '' : t('粘贴的图片', 'Pasted image')), source, ...await imageData(blob) });
}

function imageFileName(url) {
  if (url.protocol === 'data:') return t('网页图片', 'Web image');
  try {
    return decodeURIComponent(url.pathname.split('/').pop() || t('网页图片', 'Web image'));
  } catch { return t('网页图片', 'Web image'); }
}

export async function importWeb(url, name, post, fallbackUrls = [], fallbackFile) {
  let lastError;
  for (const candidate of new Set([url, ...fallbackUrls])) {
    const source = new URL(candidate);
    const embedded = source.protocol === 'data:';
    let data, title;
    try {
      const res = embedded ? await fetch(candidate) : browserMode
        ? await fetch(candidate, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) })
        : await fetch('api/fetch-image', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: candidate }),
      });
      data = await imageData(await responseBlob(res));
      if (isPinterestImageUrl(source) || pinLink(source)) {
        title = cleanPinterestTitle(name);
        const encoded = res.headers.get('X-Moodboard-Image-Name');
        if (!title && encoded) {
          try { title = cleanPinterestTitle(decodeURIComponent(encoded)); }
          catch { /* An unreadable title does not invalidate the image. */ }
        }
      } else title = name || imageFileName(source);
    } catch (error) {
      lastError = error;
      continue;
    }
    return post('api/assets', { name: title, source: embedded ? '' : candidate, ...data });
  }
  if (fallbackFile) return importBlob(fallbackFile, cleanPinterestTitle(name), url, post);
  if (browserMode) throw new Error(t(
    '此网站不允许直接读取图片。请在原网页复制图片，然后在画板里粘贴。',
    'The browser could not read this image. Copy the image on the original site and paste it here.'
  ));
  throw lastError;
}
