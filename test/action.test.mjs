import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { cleanPng } from 'badgeveil'

test('CI check handles spaces, findings, bad paths and private filenames', { skip: process.platform === 'win32' }, t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'badgeveil-action-')))
  const action = fileURLToPath(new URL('../', import.meta.url))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sample = readFileSync(join(action, 'examples/demo-badge.png'))
  mkdirSync(join(dir, 'share copies'))
  writeFileSync(join(dir, 'share copies', 'private-name.png'), cleanPng(sample))
  writeFileSync(join(dir, 'private-name.png'), sample)
  function check(input, status) {
    const result = spawnSync('bash', [join(action, 'scripts/scan-ci.sh')], {
      env: { PATH: process.env.PATH, GITHUB_ACTION_PATH: action, GITHUB_WORKSPACE: dir, BADGEVEIL_PATH: input },
      encoding: 'utf8',
    })
    assert.equal(result.status, status, result.stdout + result.stderr)
    assert.equal(result.stderr, '')
    assert.doesNotMatch(result.stdout, /private-name|example\.invalid|share copies/)
  }
  check('share copies', 0)
  check('private-name.png', 1)
  check('.', 1)
  check('missing', 2)
  check('', 2)
  check('share copies/../private-name.png', 2)
  check(join(dir, 'private-name.png'), 2)
})
