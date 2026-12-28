import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import { cleanPng, inspectPng } from '../src/png.mjs'

const browser = await chromium.launch({ channel: process.env.BADGEVEIL_CHANNEL || undefined })
const demo = await readFile(new URL('../examples/demo-badge.png', import.meta.url))
const clean = Buffer.from(cleanPng(demo))
const errors = []
try {
  const page = await browser.newPage({ offline: true, locale: 'en-US', viewport: { width: 1280, height: 830 } })
  page.setDefaultTimeout(5000)
  page.on('pageerror', err => errors.push(err.message))
  page.on('request', req => { if (/^https?:/.test(req.url())) errors.push('network attempt') })
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()) })
  const button = name => page.getByRole('button', { name, exact: true })
  const text = name => page.getByText(name, { exact: true }).waitFor()
  const input = page.locator('input[type=file]')
  const upload = (buffer, name = 'input.png') => input.setInputFiles({ buffer, name, mimeType: 'image/png' })
  const app = new URL('../BadgeVeil.html', import.meta.url)
  await page.goto(app.href)
  await text('3 removable')
  await page.locator('img').evaluate(img => img.decode())
  assert.equal(await page.locator('img').evaluate(img => img.naturalWidth), 384)
  assert.equal(await page.getByRole('listitem').count(), 3)
  assert.doesNotMatch(await page.locator('body').innerText(), /example\.invalid/)
  await button('Preview background').click()
  assert.equal(await button('Preview background').getAttribute('aria-pressed'), 'true')
  await button('Privacy & limits').click()
  await page.getByRole('dialog').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  console.log('PASS  Offline launch, preview, disclosure and metadata categories')

  await upload(demo, 'personal-name.png')
  await text('personal-name.png')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: 'Save clean copy' }).click(),
  ])
  assert.equal(download.suggestedFilename(), 'badgeveil-clean.png')
  const saved = await readFile(await download.path())
  assert.deepEqual(saved, clean)
  assert.deepEqual(inspectPng(saved).findings, [])
  await upload(saved)
  await text('No removable metadata found')
  assert.equal(await page.getByRole('link').count(), 0)
  await button('Clear file').click()
  await text('Select a PNG to get started')
  await upload(Buffer.from('bad PNG'))
  await text('This PNG could not be read. Check the file format and integrity.')
  assert.equal(await page.getByRole('link').count(), 0)
  console.log('PASS  Actual download, neutral filename, re-scan, reset and invalid input')

  async function drop(kind) {
    await page.evaluate(type => {
      const transfer = new DataTransfer()
      const bytes = type === 'large' ? new Uint8Array(32 * 1024 * 1024 + 1) :
        new Uint8Array(4)
      transfer.items.add(new File([bytes], 'test.png', { type: 'image/png' }))
      if (type === 'multiple') transfer.items.add(new File([bytes], 'second.png'))
      window.dispatchEvent(new DragEvent('dragover', { dataTransfer: transfer, cancelable: true }))
      window.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, cancelable: true }))
    }, kind)
  }
  await drop('large')
  await text('This file exceeds 32 MiB. Try the command-line tool for larger files.')
  await drop('multiple')
  await text('Open one PNG at a time. Use the command-line tool for batches.')
  await button('Load sample').click()
  await text('Sample')
  await page.evaluate(encoded => {
    const dt = new DataTransfer()
    const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
    dt.items.add(new File([bytes], 'dropped.png', {type: 'image/png'}))
    window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt }))
  }, demo.toString('base64'))
  await text('dropped.png')
  await text('3 removable')
  console.log('PASS  Size limit, multiple-file rejection, sample recovery and PNG drag and drop')

  const longName = '数字徽章-'.repeat(24) + '.png'
  await upload(demo, longName)
  await text(longName)
  for (const lang of ['en', 'zh-CN']) {
    if (lang === 'zh-CN') {
      await button('切换到中文').click()
      await text('下载清理副本')
    }
    for (const width of [320, 360, 390, 550, 768, 801, 980, 1024, 1280]) {
      await page.setViewportSize({ width, height: 820 })
      const fit = await page.evaluate(() => {
        const heading = document.querySelector('h1')
        const open = document.querySelector('button.open')
        return document.documentElement.scrollWidth <= innerWidth &&
          heading.getBoundingClientRect().right <= open.getBoundingClientRect().left &&
          heading.clientHeight < parseFloat(getComputedStyle(heading).lineHeight) * 1.2 &&
          [...document.querySelectorAll('li,.filebar,.output,.stats')].every(el => el.scrollWidth <= el.clientWidth)
      })
      assert.ok(fit, lang + ' layout at ' + width + 'px')
    }
  }
  await button('Switch to English').click()
  await text('Save clean copy')
  assert.deepEqual(errors, [])
  console.log('PASS  Both languages at 9 viewport widths, long filename and no HTTP requests')
} finally {
  await browser.close()
}
