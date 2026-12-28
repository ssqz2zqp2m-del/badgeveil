# BadgeVeil

[简体中文](README.zh-CN.md) · [Download the offline app](https://raw.githubusercontent.com/ssqz2zqp2m-del/badgeveil/main/BadgeVeil.html) · [Try a sample PNG](examples/demo-badge.png)

A digital badge can carry a recipient identifier or a verification link inside the PNG, even when neither appears in the artwork. BadgeVeil finds removable metadata and makes a separate copy for sharing, without re-encoding the image.

**Keep the original for verification.** Cleaning removes embedded badge credentials. Check the artwork for visible names, QR codes and other personal details before sharing.

## Open one image

1. Save [BadgeVeil.html](https://raw.githubusercontent.com/ssqz2zqp2m-del/badgeveil/main/BadgeVeil.html) to your device. If the browser displays the source, use **Save As** and keep the `.html` extension.
2. Open the saved file in a browser. Drop in a PNG or APNG up to 32 MiB.
3. Review the findings and download a clean copy.

The English and Chinese interface runs locally, one image at a time. The saved app makes no external requests.

![BadgeVeil showing the inspection results for a sample badge](docs/workbench.png)

## Scan or clean a batch

Use Node.js 22.12.0 or newer. Run these commands from the repository root. The CLI needs no package installation.

```sh
node bin/badgeveil.mjs scan examples/demo-badge.png
node bin/badgeveil.mjs clean --out share examples/
node bin/badgeveil.mjs scan --json share/
```

The first scan intentionally exits with `1`. The sample contains an embedded badge, a text field and a timestamp. The last scan of `share/demo-badge.png` should exit with `0`.

- Pass multiple files or directories. Directory scans recurse through `.png` files, ignoring case. Use `--` before filenames starting with a dash.
- Each input directory contributes its relative paths. Individual files keep their basename. Choose a separate output directory. The CLI creates it if needed and rejects symlinks, overlapping trees, collisions and existing targets.
- Both commands accept `--json`. Reports include paths, counts and finding categories. Metadata values stay out of the report. Filenames can still identify people, so review reports before publishing.

### Check a repository with GitHub Actions

After checkout and Node.js 22.12+ setup on Linux or macOS, add this step. Set `path` to a PNG or directory relative to your repository root. For production, replace `main` with a full commit SHA you have reviewed.

```yaml
- name: Check public badges
  uses: ssqz2zqp2m-del/badgeveil@main
  with:
    path: public/badges
```

The action only reads files. It fails on findings or errors, without listing filenames or metadata values in its output. Use the CLI locally for details.

| Exit | Meaning |
| --- | --- |
| `0` | No findings on scan, or all clean copies written |
| `1` | Scan found removable data |
| `2` | Error, including invalid input or no matching files |

## What changes

| Removed | Preserved byte for byte |
| --- | --- |
| Text chunks (`tEXt`, `iTXt`, `zTXt`), including Open Badges and XMP | Compressed pixels, palette and transparency |
| EXIF, modification time and unrecognized ancillary chunks | Color profiles, physical resolution and APNG animation data |
| Bytes after `IEND` | PNG signature and required structural chunks |

The parser checks structure and chunk CRCs without decompressing pixels or text. It cannot verify credentials, detect data hidden in pixels or guarantee anonymity. Retained color profiles may contain metadata. Removing EXIF orientation can affect how some viewers display a copy.

## JavaScript API

```js
import { readFileSync } from 'node:fs'
import { inspectPng, cleanPng } from './src/png.mjs'

const bytes = readFileSync('examples/demo-badge.png')
const report = inspectPng(bytes)
console.log(report.findings.map(item => item.category)) // ['badge', 'text', 'time']
const copy = cleanPng(bytes)
```

Both functions accept a `Uint8Array` and throw on structural errors. `inspectPng` returns `width`, `height`, `animated`, `findings` and `trailingBytes`. Each finding has `type`, `category` and `bytes`, including chunk framing. `cleanPng` returns a new `Uint8Array` and leaves the input untouched.

## Development

```sh
npm ci
npm run check
npm test
npm run build
npx playwright install chromium
npm run test:web
```

To use an existing Chrome installation, skip the Chromium download and set `BADGEVEIL_CHANNEL=chrome` for `npm run test:web`.

[MIT License](LICENSE)
