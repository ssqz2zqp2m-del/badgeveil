import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const opts = { bundle: true, write: false, minify: true, target: 'es2020', legalComments: 'none' }
const js = await build({
  ...opts, entryPoints: ['web/main.jsx'], format: 'iife',
  jsx: 'automatic', jsxImportSource: 'preact', loader: { '.png': 'binary' },
})
const css = await build({ ...opts, entryPoints: ['web/main.css'] })
const notices = await Promise.all(['LICENSE', 'node_modules/preact/LICENSE', 'node_modules/lucide-preact/LICENSE']
  .map(name => readFile(name, 'utf8')))
const script = js.outputFiles[0].text
const style = css.outputFiles[0].text
const hash = value => "'sha256-" + createHash('sha256').update(value).digest('base64') + "'"
const policy = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'", "connect-src 'none'",
  "img-src blob: data:", "script-src " + hash(script), "style-src " + hash(style),
].join('; ')
const html = `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>BadgeVeil · PNG inspector</title>
<style>${style}</style>
</head><body><noscript>Enable JavaScript for local PNG inspection. 请开启 JavaScript 以在本机检查 PNG。</noscript>
<script>${script}</script>
<!--
${notices.join('\n').replaceAll('--', '–')}
-->
</body></html>
`
await writeFile('BadgeVeil.html', html)
