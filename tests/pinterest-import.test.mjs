import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { fetchRemoteImage } from '../remote-image.mjs';

const key = '/a7/66/56/a76656e966b1958f568d63c3f1c05aec.jpg';
const cdn = 'https://i.pinimg.com/';
const embed = 'https://www.pinterest.com/oembed.json?url=' + encodeURIComponent('https://www.pinterest.com/pin/123456/');
const pin = 'https://fr.pinterest.com/pin/photography--123456/?ref=board';
const thumbnail = cdn + '236x' + key;
const photo = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);

function reply(status, content = '', headers = {}) {
  const stream = Readable.from([Buffer.from(content)]);
  stream.statusCode = status;
  stream.headers = headers;
  return stream;
}

function network(routes, calls) {
  return async url => {
    calls.push(url.href);
    assert.ok(routes[url.href], 'Unexpected request to ' + url.href);
    return routes[url.href]();
  };
}

test('a single regional Pin link resolves to its exact photo through public oEmbed', async () => {
  const calls = [];
  const request = network({
    [embed]: () => reply(200, JSON.stringify({ thumbnail_url: thumbnail })),
    [cdn + 'originals' + key]: () => reply(200, photo),
  }, calls);
  assert.deepEqual(await fetchRemoteImage(pin, request), { bytes: photo, type: 'image/jpeg' });
  assert.deepEqual(calls, [embed, cdn + 'originals' + key]);
});

test('only meaningful titles from the same Pin accompany its image', async () => {
  for (const [title, expectedName] of [['午后的工作室', '午后的工作室'], ['其中包括图片：', undefined]]) {
    const calls = [];
    const request = network({
      [embed]: () => reply(200, JSON.stringify({ title, thumbnail_url: thumbnail })),
      [cdn + 'originals' + key]: () => reply(200, photo),
    }, calls);
    const image = await fetchRemoteImage(pin, request);
    assert.equal(image.name, expectedName);
    assert.deepEqual(calls, [embed, cdn + 'originals' + key]);
  }
});

test('a shared short Pin follows only Pinterest redirects, then falls back to the published preview', async () => {
  const calls = [];
  const short = 'https://pin.it/WyKwAMsAR';
  const redirect = 'https://api.pinterest.com/url_shortener/WyKwAMsAR/redirect/';
  const request = network({
    [short]: () => reply(308, '', { location: redirect }),
    [redirect]: () => reply(302, '', { location: 'https://www.pinterest.co.uk/pin/123456/sent/?share=abc' }),
    [embed]: () => reply(200, JSON.stringify({ thumbnail_url: thumbnail })),
    [cdn + 'originals' + key]: () => reply(404),
    [cdn + '736x' + key]: () => reply(200, '<html>', { 'content-type': 'text/html' }),
    [thumbnail]: () => reply(200, photo),
  }, calls);
  assert.deepEqual(await fetchRemoteImage(short + '?tracking=abc', request), { bytes: photo, type: 'image/jpeg' });
  assert.deepEqual(calls, [short, redirect, embed, cdn + 'originals' + key, cdn + '736x' + key, thumbnail]);
});

test('a Pin without public media and a board URL both give actionable errors and store no cover image', async () => {
  await assert.rejects(fetchRemoteImage(pin, () => reply(403)), /复制图片/);
  await assert.rejects(fetchRemoteImage('https://www.pinterest.com/person/work/',
    () => reply(200, '<img src="cover.jpg">', { 'content-type': 'text/html' })), /这是网页链接/);
  const calls = [];
  await assert.rejects(fetchRemoteImage(pin, network({
    [embed]: () => reply(200, JSON.stringify({ thumbnail_url: 'https://example.org/related.jpg' })),
  }, calls)), /Pinterest 未提供/);
  assert.deepEqual(calls, [embed]);
});

test('a URL redirect outside Pinterest never receives a request from Pinterest lookups', async () => {
  for (const raw of ['https://pin.it/abc', thumbnail]) {
    const calls = [];
    await assert.rejects(fetchRemoteImage(raw, network({
      [raw]: () => reply(302, '', { location: 'https://example.org/photo.jpg' }),
    }, calls)), /复制图片/);
    assert.deepEqual(calls, [raw]);
  }
});

test('ordinary public direct images retain redirects and binary type detection', async () => {
  const calls = [];
  const original = 'https://example.org/photo';
  const asset = 'https://example.org/asset.jpg';
  const result = await fetchRemoteImage(original, network({
    [original]: () => reply(302, '', { location: '/asset.jpg' }),
    [asset]: () => reply(200, photo),
  }, calls));
  assert.deepEqual(result, { bytes: photo, type: 'image/jpeg' });
  assert.deepEqual(calls, [original, asset]);
});
