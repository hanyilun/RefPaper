import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptImageDrop } from '../public/drop-effect.js';
import { pinterestProxyLimit } from '../windows-pinterest-proxy.mjs';
import { maxImageBytes } from '../store.mjs';

test('网页只允许拖链接时接收链接，拖文件和库内图片时接收副本', () => {
  for (const [allowed, expected] of [
    ['link', 'link'], ['linkMove', 'link'], ['all', 'copy'], ['copy', 'copy'],
    ['uninitialized', 'copy'], ['copyLink', 'copy'], ['move', 'none'], ['none', 'none'],
  ]) {
    const transfer = { effectAllowed: allowed };
    const event = { dataTransfer: transfer, preventDefault() { this.cancelled = true; } };
    assert.equal(acceptImageDrop(event), expected !== 'none');
    assert.equal(event.cancelled, true);
    assert.equal(transfer.dropEffect, expected);
  }
});

test('系统代理只用于公开 Pin 的元数据、指定短链和有大小上限的 Pinterest 图片', () => {
  const url = 'https://i.pinimg.com/originals/a7/66/56/a76656e966b1958f568d63c3f1c05aec.jpg';
  assert.equal(pinterestProxyLimit(new URL(url)), maxImageBytes);
  for (const allowed of [
    'https://www.pinterest.com/oembed.json?url=https%3A%2F%2Fwww.pinterest.com%2Fpin%2F99360735500167749%2F',
    'https://pin.it/WyKwAMsAR', 'https://api.pinterest.com/url_shortener/WyKwAMsAR/redirect/',
  ]) assert.ok(pinterestProxyLimit(new URL(allowed)) > 0);
  for (const excluded of [
    'https://www.pinterest.com/', 'https://www.pinterest.com/oembed.json?url=https://example.com/',
    'https://i.pinimg.com/', url.replace('i.pinimg.com', 'images.example.org'),
    url.replace('https:', 'http:'), url.replace('i.pinimg.com', 'i.pinimg.com:8443'),
  ]) assert.equal(pinterestProxyLimit(new URL(excluded)), 0);
});
