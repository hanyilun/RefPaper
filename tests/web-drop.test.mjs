import assert from 'node:assert/strict';
import test from 'node:test';
import { captureTransfer, importWeb } from '../public/imports.js';

const pin = 'https://fr.pinterest.com/pin/water--12345/';
const photo = 'https://i.pinimg.com/236x/ab/cd/ef/picture.jpg';
const file = new File(['image bytes'], 'picture.jpg', { type: 'image/jpeg' });
const transfer = (flavors, files = []) => ({ files, getData: type => flavors[type] ?? '' });

test('拖拽同时提供 Pin 和图片网址时优先导入图像，保留同一个 Pin 作后备', () => {
  const dropped = captureTransfer(transfer({
    'text/uri-list': '# clipboard\r\n' + pin,
    'DownloadURL': 'image/jpeg:photo.jpg:' + photo,
  }, [file]));
  assert.equal(dropped.url, photo);
  assert.deepEqual(dropped.fallbackUrls, [pin]);
  assert.equal(dropped.fallbackFile, file);
});

test('只有链接的 Pin 卡片可用普通文本或浏览器的带标题网址拖入', () => {
  assert.equal(captureTransfer(transfer({ 'text/plain': pin })).url, pin);
  const titled = captureTransfer(transfer({ 'text/x-moz-url': pin + '\n草地办公室' }));
  assert.equal(titled.url, pin);
  assert.equal(titled.name, '草地办公室');
  assert.equal(captureTransfer(transfer({ 'text/x-moz-url': pin + '\n其中包括图片：' })).name, undefined);
  assert.equal(captureTransfer(transfer({
    'text/uri-list': pin, 'text/x-moz-url': 'https://www.pinterest.com/pin/999/\n旁边作品的标题',
  })).name, undefined);
  assert.equal(captureTransfer(transfer({ 'text/uri-list': 'https://pin.it/Ab123' })).url, 'https://pin.it/Ab123');
});

test('内部资料库、桌面图片与粘贴图像仍然按原对象导入', () => {
  assert.equal(captureTransfer(transfer({ 'application/x-mdb-asset': 'existing', 'text/plain': pin })).assetId, 'existing');
  assert.deepEqual(captureTransfer(transfer({}, [file])).files, [file]);
  assert.deepEqual(captureTransfer({ ...transfer({}), items: [{ kind: 'file', getAsFile: () => file }] }).files, [file]);
  const pasted = captureTransfer(transfer({ 'text/plain': pin }, [file]), { preferFiles: true });
  assert.deepEqual(pasted.files, [file]);
  assert.equal(pasted.url, undefined);
});

function mockImageDecoding(t) {
  const originalImage = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  const originalReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
  globalThis.Image = class { decode() { return Promise.resolve(); } };
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,AA=='; this.onload(); } };
  t.after(() => {
    if (originalImage) Object.defineProperty(globalThis, 'Image', originalImage);
    else delete globalThis.Image;
    if (originalReader) Object.defineProperty(globalThis, 'FileReader', originalReader);
    else delete globalThis.FileReader;
  });
}

test('取到 Pin 的标题时用标题，无标题时交给画板编号', async t => {
  mockImageDecoding(t);
  let header = encodeURIComponent('夜间电车');
  t.mock.method(globalThis, 'fetch', async () =>
    new Response('image bytes', { headers: { 'X-Moodboard-Image-Name': header } }));
  const savedName = (_, data) => data.name;
  assert.equal(await importWeb(pin, '其中包括图片：', savedName), '夜间电车');
  assert.equal(await importWeb(pin, '另一版电车', savedName), '另一版电车');
  header = '';
  assert.equal(await importWeb(photo, '这张图片可能包含：火车', savedName), '');
});

test('图片下载失败时尝试下一地址，存档失败时只提交一次', async t => {
  mockImageDecoding(t);
  const urls = [];
  t.mock.method(globalThis, 'fetch', async (_, options) => {
    urls.push(JSON.parse(options.body).url);
    return urls.length === 1 ? new Response('{}', { status: 404 }) : new Response('image bytes');
  });
  let writes = 0;
  await assert.rejects(importWeb(photo, '作品', () => {
    writes++;
    throw new Error('无法保存');
  }, [pin, 'https://pin.it/spare'], file), /无法保存/);
  assert.deepEqual(urls, [photo, pin]);
  assert.equal(writes, 1);
});
