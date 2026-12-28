import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync,
  symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../bin/badgeveil.mjs', import.meta.url))
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)
const secret = 'SyntheticPrivateValue'
function withText() {
  const body = Buffer.from('tEXtComment\0' + secret)
  const chunk = Buffer.alloc(body.length + 8)
  chunk.writeUInt32BE(body.length - 4)
  body.copy(chunk, 4)
  let crc = -1
  for (const byte of body) {
    crc ^= byte
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  chunk.writeUInt32BE(~crc >>> 0, body.length + 4)
  return Buffer.concat([pixel.subarray(0, -12), chunk, pixel.subarray(-12)])
}
const original = withText()

function workspace(t) {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'badgeveil-cli-')))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const path = name => join(cwd, name)
  function put(name, bytes = original) {
    mkdirSync(dirname(path(name)), { recursive: true })
    writeFileSync(path(name), bytes)
  }
  function run(status, ...args) {
    const result = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' })
    assert.ifError(result.error)
    const { stdout, stderr } = result
    assert.equal(result.status, status, stdout + stderr)
    assert.equal((stdout + stderr).includes(secret), false)
    return stdout
  }
  return { path, put, run }
}

test('usage, version, invalid options and literal filenames', t => {
  const { put, run } = workspace(t)
  assert.match(run(0, '--help'), /clean --out DIR/)
  assert.equal(run(0, '--version').trim(), '1.0.0')
  assert.ok(JSON.parse(run(2, 'clean', '--json', 'x.png')).errors.length)
  run(2, 'scan', '--out', 'dest', 'x.png')
  run(2, 'scan', '--unknown')
  put('-photo.png', pixel)
  run(0, 'scan', '--', '-photo.png')
})

test('recursive scans report counts and paths without private values', t => {
  const { put, run } = workspace(t)
  put('assets/icon.png', pixel)
  put('assets/学习/badge.PNG')
  put('assets/ignore.txt', secret)
  const scan = JSON.parse(run(1, 'scan', '--json', 'assets'))
  assert.deepEqual(scan.summary, { files: 2, flagged: 1, findings: 1, written: 0 })
  const item = scan.files.find(f => f.findings.length)
  assert.equal(item.path, join('assets', '学习', 'badge.PNG'))
  assert.equal(item.findings[0].type, 'tEXt')
  assert.match(run(1, 'scan', 'assets'), /1 flagged/)
})

test('clean preserves the tree, skips non-PNG files and leaves sources unchanged', t => {
  const { path, put, run } = workspace(t)
  put('src/a/b.png')
  put('src/ignore.csv', 'skip')
  put('other/file.png', Buffer.concat([pixel, Buffer.from(secret)]))
  const report = JSON.parse(run(0, 'clean', '--json', '--out', 'out', 'src', 'other/file.png'))
  assert.equal(report.summary.written, 2)
  assert.equal(report.files[1].trailingBytes, secret.length)
  assert.equal(existsSync(path('out/ignore.csv')), false)
  assert.deepEqual(readFileSync(path('out/a/b.png')), pixel)
  assert.deepEqual(readFileSync(path('out/file.png')), pixel)
  assert.deepEqual(readFileSync(path('src/a/b.png')), original)
  run(0, 'scan', 'out')
})

test('invalid batches return 2 and do not write earlier files', t => {
  const { path, put, run } = workspace(t)
  put('src/a.png')
  put('src/b.png', secret)
  const scan = JSON.parse(run(2, 'scan', '--json', 'src'))
  assert.equal(scan.errors[0].path, join('src', 'b.png'))
  assert.equal(scan.summary.flagged, 1)
  run(2, 'clean', '--out', 'out', 'src')
  assert.equal(existsSync(path('out')), false)
})

test('reject existing files, overlapping trees and ambiguous destinations before writing', t => {
  const { path, put, run } = workspace(t)
  put('src/a.png')
  put('src/b.png')
  put('out/b.png', 'keep me')
  put('other/A.png')
  run(2, 'clean', '--out', 'out', 'src')
  assert.equal(readFileSync(path('out/b.png'), 'utf8'), 'keep me')
  assert.equal(existsSync(path('out/a.png')), false)
  run(2, 'clean', '--out', 'src/out', 'src')
  run(2, 'clean', '--out', 'src', 'src/a.png')
  run(2, 'clean', '--out', 'copies', 'src', 'other')
  assert.equal(existsSync(path('copies')), false)
  assert.equal(existsSync(path('src/out')), false)
})

test('reject links inside input and output trees and their ancestors', t => {
  const { path, put, run } = workspace(t)
  put('src/icons/a.png')
  put('outside/b.png')
  mkdirSync(path('out'))
  const link = process.platform === 'win32' ? 'junction' : 'dir'
  symlinkSync(path('outside'), path('out/icons'), link)
  run(2, 'clean', '--out', 'out', 'src')
  run(2, 'clean', '--out', 'out/icons/share', 'src')
  run(2, 'scan', 'out/icons/b.png')
  run(2, 'scan', 'out')
  assert.equal(existsSync(path('outside/a.png')), false)
  assert.equal(existsSync(path('outside/share')), false)
})

test('check path components before resolving a parent directory', t => {
  const { path, put, run } = workspace(t)
  put('input/a.png')
  put('real/folder/b.png')
  const link = process.platform === 'win32' ? 'junction' : 'dir'
  symlinkSync(path('real/folder'), path('input/link'), link)
  // Keep the literal '..' in these arguments. path.join would collapse it.
  run(2, 'scan', 'input/link/../a.png')
  run(2, 'clean', '--out', 'input/link/../copies', 'real/folder')
  assert.equal(existsSync(path('input/copies')), false)
  assert.equal(existsSync(path('real/copies')), false)
  run(1, 'scan', 'real/folder/../../input/a.png')
})

test('reject empty scans, missing inputs and file/directory collisions', t => {
  const { path, put, run } = workspace(t)
  put('empty/readme.txt', 'not an image')
  run(2, 'scan', 'empty')
  run(2, 'scan', 'missing.png')
  put('one/icon.png')
  put('two/icon.png/photo.png')
  run(2, 'clean', '--out', 'copies', 'one', 'two')
  assert.equal(existsSync(path('copies')), false)
})
