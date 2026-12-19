import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InputError, imageType, maxImageBytes } from './store.mjs';
import { BoardLibrary } from './board-library.mjs';
import { chooseBoardFile } from './choose-board-file.mjs';
import { fetchRemoteImage } from './remote-image.mjs';

const project = path.dirname(fileURLToPath(import.meta.url));
const publicRoot = path.join(project, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.ico': 'image/x-icon',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

async function body(req, limit = 1024 * 1024) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
    throw new InputError('需要 application/json', 415);
  }
  if (Number(req.headers['content-length']) > limit) throw new InputError('请求内容过大', 413);
  const parts = [];
  let count = 0;
  for await (const chunk of req) {
    count += chunk.length;
    if (count > limit) throw new InputError('请求内容过大', 413);
    parts.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(parts).toString('utf8')); }
  catch { throw new InputError('无法读取 JSON'); }
}

function sendFile(req, res, file, type, isAsset = false) {
  const info = fs.statSync(file, { throwIfNoEntry: false });
  if (!info?.isFile()) throw new InputError('文件不存在', 404);
  if (isAsset) {
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; style-src 'unsafe-inline'");
  } else {
    // A language switch or a new board reloads the page. Reuse unchanged UI files.
    const etag = `W/"${info.size}-${info.mtimeMs}"`;
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { 'Cache-Control': 'no-cache' });
      return res.end();
    }
  }
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size,
    'Cache-Control': isAsset ? 'private, max-age=31536000, immutable' : 'no-cache' });
  if (req.method === 'HEAD') res.end();
  else {
    const stream = fs.createReadStream(file);
    stream.on('error', () => res.destroy());
    res.on('close', () => stream.destroy());
    stream.pipe(res);
  }
}

export function createLocalServer(dataDir) {
  let library;
  let choosingFile = false;
  const listeners = new Map();
  const server = http.createServer(async (req, res) => {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      const host = req.headers.host;
      const port = server.address().port;
      const validHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
      if (port === 80) { validHosts.add('127.0.0.1'); validHosts.add('localhost'); }
      if (!validHosts.has(host)) throw new InputError('本地画板仅接受本机访问', 403);
      if (req.headers.origin && req.headers.origin !== 'http://' + host) {
        throw new InputError('请在本地画板中操作', 403);
      }
      const url = new URL(req.url, 'http://' + host);
      if (req.method === 'GET' && url.pathname === '/api/boards') return json(res, 200, library.list());
      if (req.method === 'GET' && url.pathname === '/api/boards/active') return json(res, 200, { id: library.activeId });
      if (req.method === 'POST' && url.pathname === '/api/boards') {
        const payload = await body(req, 8192);
        return json(res, 201, library.create(payload?.name));
      }
      if (req.method === 'POST' && url.pathname === '/api/boards/open') {
        return json(res, 200, library.open(await body(req, 32768)));
      }
      if (req.method === 'POST' && url.pathname === '/api/boards/browse') {
        const options = await body(req, 8192);
        if (choosingFile) throw new InputError('已有一个选择存档的窗口打开', 409);
        choosingFile = true;
        const controller = new AbortController();
        res.once('close', () => controller.abort());
        try { return json(res, 200, { path: await chooseBoardFile(dataDir, controller.signal, options?.lang === 'en') }); }
        finally { choosingFile = false; }
      }
      if (['GET', 'HEAD'].includes(req.method) && ['/', '/index.html'].includes(url.pathname)) {
        const lang = url.searchParams.get('lang');
        const query = ['zh', 'en'].includes(lang) ? '?lang=' + lang : '';
        res.writeHead(302, { Location: '/b/' + library.activeId + '/' + query, 'Cache-Control': 'no-store' });
        return res.end();
      }
      // Old tabs and clients without a board prefix always address the original archive.
      const scoped = /^\/b\/([a-z0-9-]+)(\/.*)$/.exec(url.pathname);
      const id = scoped?.[1] ?? 'default';
      const route = scoped?.[2] ?? url.pathname;
      if (['GET', 'HEAD'].includes(req.method) && !route.startsWith('/api/') && !route.startsWith('/assets/')) {
        const relative = route === '/' ? '/index.html' : decodeURIComponent(route);
        if (!/^\/[\w\-/.]+$/.test(relative) || relative.split('/').some(part => part === '..' || part.startsWith('.'))) {
          throw new InputError('文件不存在', 404);
        }
        const file = path.join(publicRoot, relative);
        return sendFile(req, res, file, types[path.extname(file)] || 'application/octet-stream');
      }
      const store = library.get(id);
      const assetForClient = asset => scoped ? { ...asset, url: '/b/' + id + asset.url } : asset;
      const boardForClient = board => scoped ? { ...board, assets: board.assets.map(assetForClient) } : board;
      if (req.method === 'GET' && route === '/api/health') {
        json(res, 200, { ok: true, app: 'local-moodboard', dataDir: store.root, dataRoot: store.root, revision: store.board.revision });
      } else if (req.method === 'GET' && route === '/api/board') {
        json(res, 200, boardForClient(store.board));
      } else if (req.method === 'GET' && route === '/api/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write(`retry: 1000\nevent: revision\ndata: ${store.board.revision}\n\n`);
        if (!listeners.has(id)) {
          const clients = new Set();
          listeners.set(id, clients);
          store.onChange = revision => {
            for (const client of clients) client.write(`event: revision\ndata: ${revision}\n\n`);
          };
        }
        const clients = listeners.get(id);
        clients.add(res);
        const heartbeat = setInterval(() => res.write(': heartbeat\n\n'), 20000);
        heartbeat.unref();
        res.on('close', () => { clearInterval(heartbeat); clients.delete(res); });
      } else if (req.method === 'POST' && route === '/api/op') {
        json(res, 200, boardForClient(store.operate(await body(req))));
      } else if (req.method === 'POST' && route === '/api/assets') {
        json(res, 200, assetForClient(store.importAsset(await body(req, Math.ceil(maxImageBytes * 4 / 3) + 65536))));
      } else if (req.method === 'POST' && route === '/api/fetch-image') {
        const data = await body(req, 65536);
        const image = await fetchRemoteImage(data?.url);
        if (image.name) {
          const title = Array.from(image.name.toWellFormed()).slice(0, 180).join('');
          res.setHeader('X-Moodboard-Image-Name', encodeURIComponent(title));
        }
        res.writeHead(200, { 'Content-Type': image.type, 'Cache-Control': 'no-store',
          'Content-Security-Policy': "sandbox; default-src 'none'" });
        res.end(image.bytes);
      } else if (['GET', 'HEAD'].includes(req.method) && route.startsWith('/assets/')) {
        const match = /^\/assets\/([a-f0-9]{64}\.([a-z]+))$/.exec(route);
        if (!match || !imageType(match[2])) throw new InputError('文件不存在', 404);
        sendFile(req, res, path.join(store.root, 'assets', match[1]), imageType(match[2]), true);
      } else throw new InputError('接口不存在', 404);
    } catch (err) {
      if (res.headersSent || res.destroyed) return;
      if (!err.status) console.error(err);
      json(res, err.status || 500, { error: err.status ? err.message : '画板操作未保存，请检查数据目录或重试。' });
    }
  });
  // Acquire the port first so double launches never initialise competing stores.
  server.prependOnceListener('listening', () => {
    library = new BoardLibrary(dataDir);
  });
  server.once('close', () => library?.close());
  server.stop = () => {
    for (const clients of listeners.values()) for (const client of clients) client.end();
    return new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  };
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.MDB_PORT || 47321);
  const dataDir = path.resolve(process.env.MDB_DATA_DIR || path.join(project, 'data'));
  const server = createLocalServer(dataDir);
  server.on('error', error => { console.error(error.message); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => {
    console.log(`RefPaper http://127.0.0.1:${server.address().port}/`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.stop());
}
