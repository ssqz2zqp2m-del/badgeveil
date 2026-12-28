import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, inflateSync } from 'node:zlib';
import { cleanPng, inspectPng } from 'badgeveil';

const demo = readFileSync(new URL('../examples/demo-badge.png', import.meta.url));
const signature = Buffer.from('89504e470d0a1a0a', 'hex');

// Check the exported file independently, including the CRC of every retained chunk.
function chunks(input) {
  const png = Buffer.from(input);
  assert.deepEqual(png.subarray(0, 8), signature);
  const result = [];
  for (let offset = 8; offset < png.length;) {
    const end = offset + 8 + png.readUInt32BE(offset);
    const body = png.subarray(offset + 4, end);
    assert.equal(crc32(body), png.readUInt32BE(end));
    result.push({ name: body.toString('ascii', 0, 4), data: body.subarray(4),
      raw: png.subarray(offset, end + 4) });
    offset = end + 4;
  }
  return result;
}

function chunk(name, data = Buffer.alloc(0)) {
  const raw = Buffer.alloc(12 + data.length);
  raw.writeUInt32BE(data.length);
  raw.write(name, 4, 'ascii');
  raw.set(data, 8);
  raw.writeUInt32BE(crc32(raw.subarray(4, -4)), raw.length - 4);
  return raw;
}

test('the published demo cleans to an identical RGBA image in one pass', () => {
  const original = chunks(demo);
  assert.deepEqual(original.map(c => c.name), ['IHDR', 'iTXt', 'tEXt', 'tIME', 'IDAT', 'IEND']);
  const [header, credential, comment, time, image, end] = original;
  const info = { width: 384, height: 384, animated: false, trailingBytes: 0 };
  const input = new Uint8Array(demo);
  assert.deepEqual(inspectPng(input), { ...info, findings: [
    { type: 'iTXt', category: 'badge', bytes: credential.raw.length },
    { type: 'tEXt', category: 'text', bytes: comment.raw.length },
    { type: 'tIME', category: 'time', bytes: time.raw.length },
  ] });
  const output = cleanPng(input);
  assert.deepEqual(Buffer.from(input), demo);
  const retained = chunks(output);
  assert.deepEqual(retained, [header, image, end]);
  const scanlines = inflateSync(retained[1].data);
  assert.equal(scanlines.length, (384 * 4 + 1) * 384);
  assert.deepEqual(scanlines, inflateSync(image.data));
  assert.deepEqual(inspectPng(output), { ...info, findings: [] });
  assert.deepEqual(cleanPng(output), output);
});

test('removes repeated credentials, a maximum-length keyword and an appended second file', () => {
  const [header, badge, , , image, end] = chunks(demo);
  const longKey = chunk('tEXt', Buffer.from('a'.repeat(79) + '\0value'));
  const input = Buffer.concat([signature, header.raw, badge.raw, longKey, image.raw,
    badge.raw, end.raw, demo]);
  const report = inspectPng(input);
  assert.deepEqual(report.findings.map(f => f.category), ['badge', 'text', 'badge', 'trailing']);
  assert.equal(report.trailingBytes, demo.length);
  const result = cleanPng(input);
  assert.deepEqual(Buffer.from(result), Buffer.concat([signature, header.raw, image.raw, end.raw]));
  assert.equal(input.length - result.length, report.findings.reduce((sum, f) => sum + f.bytes, 0));
});

test('retains color information and every IDAT boundary, including empty fragments', () => {
  const [header, badge, , , image, end] = chunks(demo);
  const prefix = [signature, header.raw, chunk('sRGB', Buffer.of(0)), chunk('sBIT', Buffer.of(8, 8, 8, 8))];
  const tail = [chunk('IDAT', image.data.subarray(0, 1)), chunk('IDAT'),
    chunk('IDAT', image.data.subarray(1)), end.raw];
  const output = cleanPng(Buffer.concat([...prefix, badge.raw, ...tail]));
  assert.deepEqual(Buffer.from(output), Buffer.concat([...prefix, ...tail]));
  const parts = chunks(output).filter(c => c.name === 'IDAT').map(c => c.data);
  assert.deepEqual(inflateSync(Buffer.concat(parts)), inflateSync(image.data));
});
