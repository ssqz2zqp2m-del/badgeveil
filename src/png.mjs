/**
 * Structural PNG inspection, without decoding pixels or inflating text.
 * Cleaning preserves color profiles and image data bit-for-bit. It does not
 * detect visible information, hidden data in pixels, or validate credentials.
 */
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const KEEP = new Set([
  'IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'bKGD', 'pHYs',
  'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'cLLI',
  'acTL', 'fcTL', 'fdAT',
]);
const FIXED_SIZES = new Map([
  ['IHDR', 13], ['IEND', 0], ['gAMA', 4], ['cHRM', 32], ['sRGB', 1],
  ['cICP', 4], ['mDCV', 24], ['cLLI', 8], ['pHYs', 9], ['acTL', 8], ['fcTL', 26],
]);
const BEFORE_PALETTE = new Set(['cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'cLLI']);
const REPEATABLE = new Set(['IDAT', 'fcTL', 'fdAT']);
const DEPTHS = new Map([
  [0, [1, 2, 4, 8, 16]], [2, [8, 16]], [3, [1, 2, 4, 8]], [4, [8, 16]], [6, [8, 16]],
]);
const MAX_CHUNKS = 100_000; // Bound allocations even for a stream of empty chunks.

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, i) => {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0);
  return c;
});

function crc32(bytes, start, end) {
  let crc = 0xffffffff;
  for (let i = start; i < end; i++) crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

function ensure(condition, reason) {
  if (!condition) throw new Error('Invalid PNG: ' + reason);
}

function classify(type, data) {
  if (type === 'eXIf') return { type, category: 'exif' };
  if (type === 'tIME') return { type, category: 'time' };
  if (type !== 'tEXt' && type !== 'zTXt' && type !== 'iTXt') {
    return { type: 'unknown', category: 'other' };
  }

  // Read at most the 79-byte Latin-1 keyword and its separator. Never return it.
  const end = data.subarray(0, 80).indexOf(0);
  ensure(end > 0, 'invalid text keyword');
  const keyword = String.fromCharCode(...data.subarray(0, end)).toLowerCase();
  if (/^open[ _-]?badge(?:s|credential)?$/.test(keyword)) return { type, category: 'badge' };
  if (keyword === 'xml:com.adobe.xmp' || keyword === 'xmp') return { type, category: 'xmp' };
  return { type, category: 'text' };
}

function parse(bytes, onRemove) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected a Uint8Array of PNG bytes');
  ensure(SIGNATURE.every((byte, i) => bytes[i] === byte), 'signature mismatch');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const findings = [];
  const seen = new Set();
  let width, height, color, depth, paletteSize;
  let frames = 0, frameCount = 0, sequence = 0, needsFrameData = false;
  let expectsFdAT = false;
  let cursor = 8, chunks = 0, idatClosed = false, imageBytes = 0;

  function remove(start, end, info) {
    findings.push({ ...info, bytes: end - start });
    if (onRemove) onRemove(start, end);
  }

  while (cursor < bytes.length) {
    if (++chunks > MAX_CHUNKS) throw new Error('Unsupported PNG: more than 100000 chunks');
    ensure(bytes.length - cursor >= 12, 'truncated chunk header');
    const size = view.getUint32(cursor);
    const offset = cursor + 8;
    const end = offset + size;
    ensure(size <= 0x7fffffff && end + 4 <= bytes.length, 'invalid chunk length');
    const type = String.fromCharCode(...bytes.subarray(cursor + 4, offset));
    ensure(/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type), 'invalid chunk type');
    ensure(crc32(bytes, cursor + 4, end) === view.getUint32(end), 'CRC mismatch');
    ensure(chunks !== 1 || type === 'IHDR', 'expected IHDR first');
    const data = bytes.subarray(offset, end);
    const afterData = seen.has('IDAT');
    if (afterData && type !== 'IDAT') idatClosed = true;

    if (!KEEP.has(type)) {
      ensure(type[0] >= 'a', 'unrecognized critical chunk');
      remove(cursor, end + 4, classify(type, data));
    } else {
      ensure(!seen.has(type) || REPEATABLE.has(type), 'duplicate singleton chunk');
      ensure(!FIXED_SIZES.has(type) || size === FIXED_SIZES.get(type), 'wrong fixed chunk size');
      if (BEFORE_PALETTE.has(type)) ensure(!seen.has('PLTE'), 'misplaced color information');
      if (afterData) ensure(REPEATABLE.has(type) || type === 'IEND', 'misplaced rendering chunk');

      switch (type) {
        case 'IHDR':
          width = view.getUint32(offset);
          height = view.getUint32(offset + 4);
          depth = data[8];
          color = data[9];
          ensure(width && height && width <= 0x7fffffff && height <= 0x7fffffff, 'invalid dimensions');
          ensure(DEPTHS.get(color)?.includes(depth), 'invalid color type or depth');
          ensure(data[10] === 0 && data[11] === 0 && data[12] <= 1, 'unsupported image method');
          break;
        case 'PLTE':
          paletteSize = size / 3;
          ensure(!seen.has('tRNS') && !seen.has('bKGD'), 'misplaced palette');
          ensure(color !== 0 && color !== 4 && size % 3 === 0 && size > 0 && size <= 768, 'invalid palette');
          ensure(color !== 3 || paletteSize <= 2 ** depth, 'palette exceeds bit depth');
          break;
        case 'tRNS':
          ensure((color === 0 && size === 2) || (color === 2 && size === 6) ||
            (color === 3 && size > 0 && size <= paletteSize), 'invalid transparency');
          break;
        case 'bKGD':
          ensure(size === [2, 0, 6, 1, 2, 0, 6][color] &&
            (color !== 3 || data[0] < paletteSize), 'invalid background');
          break;
        case 'sBIT':
          ensure(size === [1, 0, 3, 3, 2, 0, 4][color], 'invalid significant bits');
          break;
        case 'acTL':
          frames = view.getUint32(offset);
          ensure(frames > 0, 'empty animation');
          break;
        case 'fcTL': {
          ensure(frames && !needsFrameData && view.getUint32(offset) === sequence++, 'invalid frame sequence');
          const w = view.getUint32(offset + 4), h = view.getUint32(offset + 8);
          const x = view.getUint32(offset + 12), y = view.getUint32(offset + 16);
          ensure(w && h && x + w <= width && y + h <= height, 'frame outside canvas');
          ensure(afterData || (w === width && h === height), 'invalid default frame');
          ensure(data[24] <= 2 && data[25] <= 1, 'invalid frame operation');
          frameCount++;
          needsFrameData = true;
          expectsFdAT = afterData;
          break;
        }
        case 'fdAT':
          ensure(expectsFdAT && size >= 4 && view.getUint32(offset) === sequence++,
            'invalid animation data');
          if (size > 4) needsFrameData = false;
          break;
        case 'IDAT':
          ensure(!idatClosed, 'nonconsecutive IDAT');
          ensure(color !== 3 || paletteSize, 'missing palette');
          imageBytes += size;
          if (size) needsFrameData = false;
          break;
        case 'IEND': {
          ensure(imageBytes > 0, 'missing image data');
          ensure(frameCount === frames && !needsFrameData, 'incomplete animation');
          const trailingBytes = bytes.length - end - 4;
          if (trailingBytes) remove(end + 4, bytes.length, { type: 'trailing', category: 'trailing' });
          return { width, height, animated: frames > 0, findings, trailingBytes };
        }
      }
      seen.add(type);
    }
    cursor = end + 4;
  }
  throw new Error('Invalid PNG: missing IEND');
}

/** Report removals. Chunk sizes include length, type and CRC. */
export function inspectPng(bytes) {
  return parse(bytes);
}

/** Return an independent copy with the reported byte ranges omitted. */
export function cleanPng(bytes) {
  const ranges = [];
  let length = bytes.length;
  parse(bytes, (start, end) => {
    ranges.push([start, end]);
    length -= end - start;
  });
  const output = new Uint8Array(length);
  let source = 0, target = 0;
  for (const [start, end] of ranges) {
    output.set(bytes.subarray(source, start), target);
    target += start - source;
    source = end;
  }
  output.set(bytes.subarray(source), target);
  return output;
}
