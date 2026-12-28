#!/usr/bin/env node
import {
  closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync,
  readFileSync, realpathSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, join, parse, relative, resolve, sep } from 'node:path'
import { cleanPng, inspectPng } from '../src/png.mjs'

const help = `BadgeVeil 1.0.0
  badgeveil scan [--json] FILE_OR_DIR...
  badgeveil clean --out DIR [--json] FILE_OR_DIR...
  badgeveil --help | --version

Directories are searched recursively for .png files, ignoring case.
Clean copies keep paths relative to each input directory. Individual
files use their basename. Use a separate output directory. Symlinks,
overlapping directories and existing target files are rejected.
Use -- before a path that begins with a dash.

Exit codes
  0  success
  1  scan found removable metadata
  2  error
Review visible content before sharing. Clean copies lose embedded badges.`

const args = process.argv.slice(2)
const split = args.indexOf('--')
const json = args.slice(0, split < 0 ? args.length : split).includes('--json')
const report = {
  command: ['scan', 'clean'].includes(args[0]) ? args[0] : null,
  files: [],
  summary: { files: 0, flagged: 0, findings: 0, written: 0 },
  errors: [],
}

function fail(message) {
  throw new Error(message)
}

function options() {
  if (!report.command) fail('Choose scan or clean. Run badgeveil --help for usage.')
  let out, literal = false
  const inputs = []
  for (let i = 1; i < args.length; i++) {
    const arg = args[i]
    if (!literal && arg === '--') literal = true
    else if (!literal && arg === '--json') continue
    else if (!literal && arg === '--out') {
      if (report.command !== 'clean' || out) fail('Use --out once with clean only.')
      out = args[++i]
      if (!out || out.startsWith('-')) fail('Provide a directory after --out.')
    } else if (!literal && arg.startsWith('-')) fail('Unknown option. See badgeveil --help.')
    else if (arg) inputs.push(arg)
  }
  if (!inputs.length) fail('Provide at least one input file or directory.')
  if (report.command === 'clean' && !out) fail('Cleaning requires --out DIR.')
  return { out, inputs }
}

// Check existing ancestors before creating anything. On macOS, system
// temporary paths often begin with the /tmp or /var alias.
function checkedPath(path) {
  // Resolving the whole argument first would hide a symlink in "link/../x".
  // Start at the drive root or working directory, then walk components in order.
  const prefix = parse(path).root
  const base = resolve(prefix || '.')
  const root = parse(base).root
  const suffix = base.slice(root.length) + sep + path.slice(prefix.length)
  const parts = suffix.split(process.platform === 'win32' ? /[\\/]/ : '/').filter(Boolean)
  let current = root
  for (const part of parts) {
    if (part === '.' || part === '..') {
      if (!lstatSync(current).isDirectory()) fail('Expected a directory in the path.')
      if (part === '..') current = dirname(current)
      continue
    }
    const next = join(current, part)
    const stat = lstatSync(next, { throwIfNoEntry: false })
    if (stat?.isSymbolicLink()) {
      if (process.platform !== 'darwin' || !['/tmp', '/var'].includes(next)
          || realpathSync(next) !== '/private' + next) {
        fail('Symbolic links are not supported.')
      }
      current = realpathSync(next)
    } else current = next
  }
  return current
}

// Recheck each path at use time. Where supported, also ask the OS to
// reject a final symlink and avoid blocking on a substituted named pipe.
function readInput(src) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
  const fd = openSync(checkedPath(src), flags)
  try {
    if (!fstatSync(fd).isFile()) fail('Only regular files can be scanned.')
    return readFileSync(fd)
  } finally {
    closeSync(fd)
  }
}

// Reject ambiguous destinations even when the current filesystem is
// case-sensitive. The resulting directory may be copied to a different OS.
const key = path => path.normalize('NFC').toLowerCase()
const inside = (a, b) => key(a) === key(b) || key(b).startsWith(key(a + (a.endsWith(sep) ? '' : sep)))
const label = p => relative(process.cwd(), p) || '.'

function plan({ inputs, out }) {
  const target = out && checkedPath(out)
  const files = []
  const targets = new Set()
  if (target && lstatSync(target, { throwIfNoEntry: false })?.isDirectory() === false)
    fail('Choose a directory for --out.')

  function visit(src, name, explicit) {
    const info = lstatSync(src)
    if (info.isSymbolicLink()) fail('Input contains a symbolic link.')
    if (info.isDirectory()) {
      if (explicit && target && (inside(src, target) || inside(target, src)))
        fail('Keep input and output directories separate.')
      for (const entry of readdirSync(src).sort()) {
        visit(join(src, entry), join(name, entry), false)
      }
    } else if (explicit || /\.png$/i.test(name)) {
      if (!info.isFile()) fail('Only regular files can be scanned.')
      const dest = target && checkedPath(join(target, name))
      if (dest) {
        if (inside(target, src)) fail('Input files must be outside the output directory.')
        if (targets.has(key(dest))) fail('Multiple inputs would use the same output path.')
        if (lstatSync(dest, { throwIfNoEntry: false })) fail('Refusing to overwrite an existing output.')
        targets.add(key(dest))
      }
      files.push({ src, dest })
    }
  }

  for (const arg of inputs) {
    const src = checkedPath(arg)
    visit(src, lstatSync(src).isDirectory() ? '' : basename(src), true)
  }
  if (!files.length) fail('No PNG files found.')
  if (target) for (const { dest } of files) {
    for (let p = dirname(dest); p !== target && p !== dirname(p); p = dirname(p)) {
      if (targets.has(key(p))) fail('An output file would replace a directory.')
    }
  }
  return files
}

function run() {
  const jobs = plan(options())
  // Preflight the entire batch. A malformed input cannot leave half a batch.
  for (const job of jobs) {
    try {
      const { width, height, animated, findings, trailingBytes } = inspectPng(readInput(job.src))
      job.entry = { path: label(job.src), width, height, animated, findings, trailingBytes }
      report.files.push(job.entry)
      report.summary.files++
      report.summary.flagged += Number(findings.length > 0)
      report.summary.findings += findings.length
    } catch {
      report.errors.push({ path: label(job.src), message: 'Invalid or unreadable PNG.' })
    }
  }
  if (report.errors.length || !jobs[0].dest) return
  for (const { src, dest, entry } of jobs) {
    try {
      const copy = cleanPng(readInput(src))
      mkdirSync(dirname(checkedPath(dest)), { recursive: true })
      writeFileSync(checkedPath(dest), copy, { flag: 'wx' })
      entry.output = label(dest)
      report.summary.written++
    } catch {
      report.errors.push({ path: label(src), message: 'Could not create clean copy.' })
      break
    }
  }
}

function main() {
  if (args.length === 1 && ['-h', '--help'].includes(args[0])) return console.log(help)
  if (args.length === 1 && ['-v', '--version'].includes(args[0])) return console.log('1.0.0')
  try { run() } catch (e) {
    report.errors.push({ message: e.code ? 'Filesystem error (' + e.code + '). Check paths and permissions.' : e.message })
  }
  const { errors, summary, files, command } = report
  process.exitCode = errors.length ? 2 : command === 'scan' && summary.flagged ? 1 : 0
  if (json) return console.log(JSON.stringify(report))
  for (const file of files) {
    const counts = new Map()
    for (const item of file.findings) counts.set(item.category, (counts.get(item.category) ?? 0) + 1)
    const result = [...counts].map(([name, n]) => name + ' × ' + n).join(', ') || 'no removable metadata'
    console.log(JSON.stringify(file.path), result, file.output ? '→ ' + JSON.stringify(file.output) : '')
  }
  for (const e of errors) console.error('Error', e.path ? JSON.stringify(e.path) : '', e.message)
  console.log(summary.files, 'scanned,', summary.flagged, 'flagged,', summary.written, 'written')
}

main()
