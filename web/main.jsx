import { render } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import {
  Award, TextAlignStart, Clock3, FileImage, Layers, Info, X, Download,
  FileUp, LockKeyhole, CircleCheck, Globe, RotateCcw, TriangleAlert, Image,
  ScanLine, ShieldCheck, CircleHelp,
} from 'lucide-preact'
import { inspectPng, cleanPng } from '../src/png.mjs'
import example from '../examples/demo-badge.png'
import { en, zh } from './copy.mjs'

const fmt = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KiB' : (n / 1048576).toFixed(2) + ' MiB'
const icons = { badge: Award, text: TextAlignStart, time: Clock3, exif: Image, xmp: FileImage }
const maxBytes = 32 * 1024 * 1024

function inspect(input, name, sample = false) {
  const report = inspectPng(input)
  const output = cleanPng(input)
  const url = URL.createObjectURL(new Blob([output], { type: 'image/png' }))
  return { ...report, name, sample, url, size: input.length, cleaned: output.length }
}

const demo = () => inspect(example, 'demo-badge.png', true)

function Brand() {
  return <div class="brand" dir="ltr">
    <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
      <path fill="#151e40" d="M2 5h9l8 15-4.7 9zM16 5h8l-4 7.6z"/>
      <path fill="#6049dc" d="M27 5h8L21 31h-8z"/>
      <path fill="#1ab79e" d="M2 5h9l4.4 8H5.9z"/>
    </svg>BadgeVeil
  </div>
}

function Guide({ t, guide }) {
  return <dialog ref={guide} aria-labelledby="guide-title"
    onClick={event => { if (event.target === guide.current) guide.current.close() }}>
    <article>
      <div class="bar"><h2 id="guide-title">{t.help}</h2>
        <button class="tool" aria-label={t.close} onClick={() => guide.current.close()}><X size={18}/></button>
      </div>
      {t.about.map(([heading, body]) => <section key={heading}><h3>{heading}</h3><p>{body}</p></section>)}
      <div class="tiny">{t.version} · MIT</div>
    </article>
  </dialog>
}

function Preview({ file, clear, t }) {
  const [dark, toggle] = useState(false)
  const [failed, fail] = useState(false)
  const { width, height, name, animated, sample, url } = file
  const large = width * height > 16000000 || Math.max(width, height) > 8192
  return <section class="preview" aria-label={t.preview}>
    <div class="filebar">
      <FileImage size={19}/>
      <bdi title={name}>{name}</bdi>
      {sample && <span class="sample">{t.sample}</span>}
      <button aria-label={t.reset} title={t.reset} onClick={clear} class="tool"><X size={17}/></button>
    </div>
    <div class={'art' + (dark ? ' dark' : '')}>
      {large || failed ? <span>{large ? t.huge : t.noPreview}</span> :
        <img src={url} alt={t.preview} onError={() => fail(true)} />}
      <button class="tool background" title={t.compare} aria-label={t.compare} aria-pressed={dark}
        onClick={() => toggle(!dark)}><span/></button>
    </div>
    <div class="stats">
      <span>{width} × {height} px</span><span>{animated ? 'APNG' : 'PNG'}</span><span>{fmt(file.size)}</span>
    </div>
  </section>
}

// Aggregate repeated chunks so a long list cannot swamp the interface.
function grouped(findings) {
  const rows = new Map()
  for (const { type, category, bytes } of findings) {
    const key = category + '/' + type
    if (!rows.has(key)) rows.set(key, { key, category, type, count: 0, total: 0 })
    const row = rows.get(key)
    row.count++
    row.total += bytes
  }
  return Array.from(rows.values())
}

function Report({ file, t }) {
  const { findings, cleaned, url, size } = file
  const [saved, setSaved] = useState(false)
  const badge = findings.some(item => item.category === 'badge')
  // A source filename can itself identify the recipient.
  const cleanName = 'badgeveil-clean.png'
  return <section class="report" aria-labelledby="report-title">
    <div class="bar"><h2 id="report-title">{t.summary}</h2>
      <span class={'count' + (findings.length ? '' : ' green')} role="status">
        {findings.length ? t.removable(findings.length) : t.noChange}
      </span>
    </div>
    {findings.length ? <>
      <ul>{grouped(findings).map(({ key, category, type, count, total }) => {
        const Icon = icons[category] || Layers
        return <li key={key}>
          <span class={'icon ' + category}><Icon size={19}/></span>
          <strong>{t.labels[category]}</strong>
          <code>{type === 'unknown' || type === 'trailing' ? '' : type}{count > 1 && ' × ' + count}</code>
          <span class="bytes">{fmt(total)}</span>
        </li>
      })}</ul>
      <div class="notice"><Info size={16}/><span>{badge ? t.warning : t.notice}</span></div>
      <div class="output"><span>{t.size} <strong>{fmt(cleaned)}</strong></span><span>−{fmt(size - cleaned)}</span></div>
      <a href={url} class="primary save" download={cleanName} onClick={() => setSaved(true)}>
        {saved ? <CircleCheck size={19}/> : <Download size={19}/>}{t.download}
      </a>
    </> : <div class="success"><CircleCheck size={42}/><h3>{t.retained}</h3><p>{t.none}</p></div>}
  </section>
}

function App() {
  const [cn, setCn] = useState(navigator.language.toLowerCase().startsWith('zh'))
  const [file, setFile] = useState(demo)
  const [state, setState] = useState('')
  const [over, setOver] = useState(false)
  const generation = useRef(0)
  const picker = useRef()
  const guide = useRef()
  const t = cn ? zh : en
  useEffect(() => {
    document.documentElement.lang = cn ? 'zh-CN' : 'en'
    document.title = 'BadgeVeil · ' + t.heading
  }, [cn])
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])

  function reset(next = null) {
    generation.current++
    setState('')
    setFile(next)
  }

  async function open(files) {
    reset()
    const id = generation.current
    if (files.length !== 1) return setState('one')
    const input = files[0]
    if (input.size > maxBytes) return setState('big')
    setState('loading')
    try {
      const bytes = new Uint8Array(await input.arrayBuffer())
      if (generation.current === id) reset(inspect(bytes, input.name))
    } catch {
      if (generation.current === id) setState('bad')
    }
  }

  useEffect(() => {
    const drag = e => {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (!guide.current.open) setOver(true)
    }
    const leave = e => { if (!e.relatedTarget) setOver(false) }
    const drop = e => {
      e.preventDefault()
      setOver(false)
      if (!guide.current.open && e.dataTransfer.files.length) open(e.dataTransfer.files)
    }
    const events = { dragover: drag, dragleave: leave, drop }
    for (const [key, handler] of Object.entries(events)) window.addEventListener(key, handler)
    return () => { for (const [key, handler] of Object.entries(events)) window.removeEventListener(key, handler) }
  }, [])

  const choose = () => picker.current.click()
  return <>
    <header><div class="wrap navbar">
      <Brand/>
      <div class="actions">
        <span class="offline"><span/>{t.offline}</span>
        <button onClick={() => setCn(!cn)} aria-label={t.switchTo} class="plain"><Globe size={16}/>{t.language}</button>
        <button class="tool" title={t.help} aria-label={t.help} onClick={() => guide.current.showModal()}><CircleHelp size={20}/></button>
      </div>
    </div></header>
    <main class="wrap">
      <div class="intro">
        <div><h1>{t.heading}</h1><p>{t.hint}</p></div>
        <input ref={picker} hidden type="file" accept="image/png,image/apng,.png,.apng"
          aria-label={t.upload} onChange={e => { if (e.target.files.length) open(e.target.files); e.target.value = '' }}/>
        <button class="primary open" onClick={choose}><FileUp size={19}/>{t.upload}</button>
      </div>
      {file ? <div class="workspace">
        <Preview key={file.url} file={file} clear={() => reset()} t={t}/>
        <Report key={'r' + file.url} file={file} t={t}/>
      </div> : <div class="workspace empty">
        <button onClick={choose} class="drop">
          {state && state !== 'loading' ? <TriangleAlert size={36}/> : <ScanLine size={42}/>}
          <strong role={state && state !== 'loading' ? 'alert' : 'status'}>{t[state || 'open']}</strong>
        </button>
        <button class="plain" onClick={() => reset(demo())}><RotateCcw size={16}/>{t.restore}</button>
      </div>}
      <footer>
        <span><LockKeyhole size={15}/>{t.net}</span>
        <span><ShieldCheck size={16}/>{t.kept}</span>
        <button class="plain" onClick={() => guide.current.showModal()}>{t.privacy}</button>
      </footer>
    </main>
    {over && <div class="overlay"><FileUp size={46}/>{t.drop}</div>}
    <Guide t={t} guide={guide}/>
  </>
}
render(<App/>, document.body)
