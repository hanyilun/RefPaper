import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { InputError, imageFormat, imageType, maxImageBytes } from './store.mjs';
import { isPinterestImageUrl, isPinterestShortUrl, pinterestPinId } from './public/pinterest-url.js';
import { cleanPinterestTitle } from './public/pinterest-name.js';
import { openPinterestViaSystemProxy } from './windows-pinterest-proxy.mjs';

const specialNetworks = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) specialNetworks.addSubnet(address, bits, 'ipv4');
for (const [address, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]]) {
  specialNetworks.addSubnet(address, bits, 'ipv6');
}

function isPublic(address) {
  const family = net.isIP(address);
  if (family === 4) return !specialNetworks.check(address, 'ipv4');
  return family === 6 && /^[23]/.test(address) && !specialNetworks.check(address, 'ipv6');
}

function open(url, target, signal, accept) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const request = transport.get(url, {
      signal, agent: false, family: target.family,
      lookup: (_host, options, cb) => options.all
        ? cb(null, [target])
        : cb(null, target.address, target.family),
      headers: { Accept: accept },
    }, resolve);
    request.on('error', reject);
  });
}

const acceptImage = 'image/avif,image/webp,image/*;q=0.9,*/*;q=0.1';
const pinUnavailable = 'Pinterest 未提供这张 Pin 的公开图片。可以在网页上复制图片，再粘贴到画板。';
const redirectCodes = new Set([301, 302, 303, 307, 308]);

async function openOne(url, signal, accept, pinterest) {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new InputError('请拖入公开的 HTTP(S) 图片');
  }
  if (pinterest) {
    const proxied = await openPinterestViaSystemProxy(url, signal);
    if (proxied) return proxied;
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const records = net.isIP(host)
    ? [{ address: host, family: net.isIP(host) }]
    : await dns.lookup(host, { all: true, verbatim: false });
  if (!records.length || records.some(record => !isPublic(record.address))) {
    throw new InputError('请直接拖入本地文件，或使用公开图片网址');
  }
  const target = records.find(record => record.family === 4) ?? records[0];
  return open(url, target, signal, accept);
}

async function readLimited(response, limit, overflowMessage) {
  if (Number(response.headers['content-length']) > limit) throw new InputError(overflowMessage, 413);
  const chunks = [];
  let count = 0;
  for await (const chunk of response) {
    count += chunk.length;
    if (count > limit) throw new InputError(overflowMessage, 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, count);
}

async function fetchImageBytes(url, signal, openRequest, cdnOnly) {
  for (let redirects = 0; redirects <= 4; redirects++) {
    if (cdnOnly && (!isPinterestImageUrl(url) || url.protocol !== 'https:')) throw new InputError(pinUnavailable, 422);
    const response = await openRequest(url, signal, acceptImage, cdnOnly);
    try {
      if (redirectCodes.has(response.statusCode) && response.headers.location) {
        url = new URL(response.headers.location, url);
        continue;
      }
      if (response.statusCode < 200 || response.statusCode > 299) {
        throw new InputError('网站未提供此图片。请复制图片后粘贴，或拖入本地文件。', 422);
      }
      if (/^text\/html/i.test(response.headers['content-type'] || '')) {
        throw new InputError('这是网页链接。请复制图片后粘贴，或拖入本地文件。', 415);
      }
      const bytes = await readLimited(response, maxImageBytes, '图片超过 32 MB');
      return { bytes, type: imageType(imageFormat(bytes)) };
    } finally { response.destroy(); }
  }
  throw new InputError('图片重定向过多。请复制图片后粘贴。', 422);
}

async function expandShortPin(url, signal, openRequest) {
  // Only the short code is meaningful; omit any share and tracking parameters.
  url = new URL(url.pathname, 'https://pin.it');
  for (let redirects = 0; redirects < 4; redirects++) {
    const response = await openRequest(url, signal, 'text/html', true);
    try {
      if (!redirectCodes.has(response.statusCode) || !response.headers.location) break;
      url = new URL(response.headers.location, url);
      const id = pinterestPinId(url);
      if (id) return id;
      if (url.origin !== 'https://api.pinterest.com' || url.username || url.password ||
          !/^\/url_shortener\/[a-z\d]+\/redirect\/$/i.test(url.pathname)) break;
      url.search = '';
    } finally { response.destroy(); }
  }
  throw new InputError(pinUnavailable, 422);
}

async function fetchPinImage(id, signal, openRequest) {
  const endpoint = new URL('https://www.pinterest.com/oembed.json');
  endpoint.searchParams.set('url', 'https://www.pinterest.com/pin/' + id + '/');
  const response = await openRequest(endpoint, signal, 'application/json', true);
  let thumbnail, name;
  try {
    if (response.statusCode !== 200) throw new InputError(pinUnavailable, 422);
    const metadata = JSON.parse(await readLimited(response, 128 * 1024, pinUnavailable));
    thumbnail = new URL(metadata.thumbnail_url);
    if (!isPinterestImageUrl(thumbnail) || thumbnail.protocol !== 'https:') throw new InputError(pinUnavailable, 422);
    name = cleanPinterestTitle(metadata.title);
  } catch {
    throw new InputError(pinUnavailable, 422);
  } finally { response.destroy(); }

  // A Pin's oEmbed thumbnail identifies the exact file. Use the same hash to
  // request the original, retaining the published thumbnail as a fallback.
  const candidates = [];
  if (/^\/\d+x\/([\da-f]{2}\/){3}[\da-f]{32}\.\w+$/i.test(thumbnail.pathname)) {
    for (const size of ['originals', '736x']) {
      const url = new URL(thumbnail);
      url.pathname = url.pathname.replace(/^\/\d+x\//, '/' + size + '/');
      if (url.href !== thumbnail.href) candidates.push(url);
    }
  }
  candidates.push(thumbnail);
  for (const candidate of candidates) {
    try {
      const image = await fetchImageBytes(candidate, signal, openRequest, true);
      if (name) image.name = name;
      return image;
    } catch (error) {
      if (candidate === thumbnail || signal.aborted) throw error;
    }
  }
}

export async function fetchRemoteImage(raw, openRequest = openOne) {
  if (typeof raw !== 'string' || raw.length > 16000) throw new InputError('需要图片网址');
  let url;
  try { url = new URL(raw); }
  catch { throw new InputError('图片网址无效'); }
  const signal = AbortSignal.timeout(18000);
  const pinId = pinterestPinId(url);
  const short = isPinterestShortUrl(url);
  try {
    if (pinId || short) return await fetchPinImage(pinId || await expandShortPin(url, signal, openRequest), signal, openRequest);
    const cdnOnly = isPinterestImageUrl(url);
    if (cdnOnly) url.protocol = 'https:';
    return await fetchImageBytes(url, signal, openRequest, cdnOnly);
  } catch (err) {
    if (err instanceof InputError) throw err;
    throw new InputError(pinId || short ? pinUnavailable : '无法获取图片。请复制图片后粘贴，或拖入本地文件。', 422);
  }
}
