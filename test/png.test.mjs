import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { cleanPng, inspectPng } from '../src/png.mjs';

const signature = Buffer.from('89504e470d0a1a0a', 'hex');
const join = (...parts) => Buffer.concat(parts.map(part => Buffer.from(part)));
function u32(value) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(value);
  return bytes;
}

// Independent, bit-at-a-time implementation for synthetic fixtures.
function chunk(name, payload = []) {
  const data = join(name, payload);
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return join(u32(data.length - 4), data, u32(~crc >>> 0));
}

const header = (width = 1, height = 1, depth = 8, type = 6) =>
  chunk('IHDR', join(u32(width), u32(height), [depth, type, 0, 0, 0]));
const pixels = deflateSync(Buffer.from([0, 45, 91, 133, 255]));
const image = chunk('IDAT', pixels);
const end = chunk('IEND');
const png = (...meta) => join(signature, header(), ...meta, image, end);
const tag = chunk('iTXt', 'openbadgecredential\0\0\0\0\0synthetic-payload');

function reject(input, pattern = /Invalid PNG/) {
  for (const fn of [inspectPng, cleanPng]) assert.throws(() => fn(input), pattern);
}

test('recognizes a standard 1x1 PNG in a nonzero-offset view and copies it independently', () => {
  const input = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
  const sub = join([111], input, [222]).subarray(1, -1);
  assert.deepEqual(inspectPng(sub), { width: 1, height: 1, animated: false, findings: [], trailingBytes: 0 });
  const copy = cleanPng(sub);
  assert.deepEqual(Buffer.from(copy), input);
  copy.fill(0);
  assert.deepEqual(sub, input);
});

test('reports only the keyword class, never values or arbitrary keys, even for compressed tags', () => {
  const entries = [
    chunk('tEXt', 'openbadges\0opaque'),
    tag,
    chunk('zTXt', join('OpenBadgeCredential\0\0', deflateSync('private'))),
    chunk('iTXt', join('openbadges\0', [1, 0, 0, 0], deflateSync('private'))),
    chunk('tEXt', 'do-not-print\0openbadges'),
    chunk('iTXt', 'XML:com.adobe.xmp\0\0\0\0\0opaque'),
    chunk('eXIf', [73, 73, 42, 0, 8, 0, 0, 0]),
    chunk('tIME', [7, 232, 5, 6, 7, 8, 9]),
    chunk('vpAg', [1, 2, 3]),
  ];
  const types = ['tEXt', 'iTXt', 'zTXt', 'iTXt', 'tEXt', 'iTXt', 'eXIf', 'tIME', 'unknown'];
  const categories = ['badge', 'badge', 'badge', 'badge', 'text', 'xmp', 'exif', 'time', 'other'];
  const input = png(...entries);
  const report = inspectPng(new Uint8Array(input));
  assert.deepEqual(report.findings, entries.map((c, i) => ({
    type: types[i], category: categories[i], bytes: c.length,
  })));
  assert.deepEqual(Buffer.from(cleanPng(input)), png());
  assert.deepEqual(input, png(...entries));
});

test('strips metadata after image data, plus trailing bytes, without interpreting them', () => {
  const input = join(signature, header(), image, tag, end, [255, 1, 2]);
  const result = inspectPng(input);
  assert.equal(result.trailingBytes, 3);
  assert.deepEqual(result.findings.at(-1), { type: 'trailing', category: 'trailing', bytes: 3 });
  const clean = cleanPng(input);
  assert.equal(input.length - clean.length, result.findings.reduce((n, f) => n + f.bytes, 0));
  assert.deepEqual(Buffer.from(clean), png());
  assert.deepEqual(cleanPng(clean), clean);
  assert.deepEqual(inspectPng(clean).findings, []);
});

test('preserves indexed colors, transparency, physical dimensions and split IDAT exactly', () => {
  const palette = [
    header(1, 1, 1, 3), chunk('sRGB', [0]), chunk('gAMA', u32(45455)),
    chunk('PLTE', [125, 130, 13, 250, 160, 250]), chunk('bKGD', [1]), chunk('tRNS', [0, 255]),
    chunk('pHYs', join(u32(300), u32(300), [1])),
  ];
  const z = deflateSync(Buffer.from([0, 0]));
  const tail = join(chunk('IDAT', z.subarray(0, 4)), chunk('IDAT', z.subarray(4)), end);
  const bytes = join(signature, ...palette, tag, tail);
  assert.deepEqual(Buffer.from(cleanPng(bytes)), join(signature, ...palette, tail));
});

test('retains APNG frames with and without the default image in the animation', () => {
  const control = n => chunk('acTL', join(u32(n), u32(0)));
  const frame = i => chunk('fcTL', join(u32(i), u32(1), u32(1), u32(0), u32(0), [0, 1, 0, 10, 0, 0]));
  const data = i => chunk('fdAT', join(u32(i), pixels));
  for (const parts of [
    [control(2), frame(0), image, frame(1), data(2)],
    [control(1), image, frame(0), data(1)],
  ]) {
    const bytes = join(signature, header(), tag, ...parts, end);
    assert.equal(inspectPng(bytes).animated, true);
    assert.deepEqual(Buffer.from(cleanPng(bytes)), join(signature, header(), ...parts, end));
  }
  reject(png(control(1)));
  reject(png(control(1), frame(1)));
  reject(join(signature, header(), control(1), frame(0), image, data(1), end));
  reject(join(signature, header(), control(1), image, frame(0), end));
  reject(join(signature, header(), control(1), image, frame(0), data(2), end));
});

test('rejects incorrect chunk boundaries, CRCs and incomplete files', () => {
  const input = png(tag);
  for (let i = 0; i < input.length; i++) reject(input.subarray(0, i));
  for (const position of [0, 8, 16, 32, 41, input.length - 13, input.length - 1]) {
    const bad = Buffer.from(input);
    bad[position] ^= 1;
    reject(bad);
  }
  reject(join(signature, header(), u32(0xffffffff), image, end));
  reject('not bytes', TypeError);
});

test('rejects structural errors without echoing file data', () => {
  for (const bad of [
    join(signature, tag, header(), image, end), png(header()),
    join(signature, header(0), image, end), join(signature, header(1, 1, 3), image, end),
    join(signature, header(1, 1, 8, 3), image, end),
    join(signature, header(), end), join(signature, header(), chunk('IDAT'), end),
    join(signature, header(), image, tag, image, end), join(signature, header(), image, chunk('IEND', [1])),
    png(chunk('zzzz')), png(chunk('zz9a')), png(chunk('ZZZZ')),
    png(chunk('tEXt', 'no-delimiter')), png(chunk('tEXt', 'x'.repeat(80) + '\0value')),
    png(chunk('tRNS', [0])), png(chunk('PLTE', [1, 2])),
  ]) reject(bad);
  reject(png(chunk('HACK', 'secret')), /^Error: Invalid PNG: unrecognized critical chunk$/);
});
