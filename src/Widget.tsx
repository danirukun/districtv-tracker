import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Clock, Copy, Check, ArrowSquareOut, DotsSixVertical } from '@phosphor-icons/react'
import { pageTitle } from './site'

const START = Date.UTC(2026, 10, 3, 23), END = Date.UTC(2026, 10, 15, 8) // 12 server sessions, 23:00-08:00 UTC; Day 12 is the last
export type Opts = { tz: string; scale: number; theme: 'dark' | 'light'; brand: boolean; h12: boolean; date: boolean; day: boolean; opacity: number }
const DEF: Opts = { tz: 'UTC', scale: 1, theme: 'dark', brand: true, h12: false, date: false, day: true, opacity: 1 }
const validTz = (z: string) => { try { new Intl.DateTimeFormat('en', { timeZone: z }); return true } catch { return false } }
export function parse(q: URLSearchParams): Opts {
  const tz = q.get('tz') ?? 'UTC', s = Number(q.get('scale') ?? 1), op = q.get('opacity'), opN = op === null || op.trim() === '' ? NaN : Number(op)
  return { tz: validTz(tz) ? tz : 'UTC', scale: s >= 0.5 && s <= 4 ? s : 1, theme: q.get('theme') === 'light' ? 'light' : 'dark', brand: q.get('brand') !== '0', h12: q.get('h12') === '1', date: q.get('date') === '1', day: q.get('day') !== '0', opacity: Number.isFinite(opN) ? Math.round(Math.min(1, Math.max(0, opN)) * 100) / 100 : 1 }
}
export function query(o: Opts) {
  const q = new URLSearchParams()
  if (o.tz !== 'UTC') q.set('tz', o.tz); if (o.scale !== 1) q.set('scale', String(o.scale)); if (o.theme !== 'dark') q.set('theme', 'light')
  if (!o.brand) q.set('brand', '0'); if (o.h12) q.set('h12', '1'); if (o.date) q.set('date', '1'); if (!o.day) q.set('day', '0'); if (o.opacity !== 1) q.set('opacity', String(o.opacity))
  return q
}
const K = 2
const PAD = 4
// Fallback estimate in unit (1x, pre-K) pixels; the config page replaces it with the measured face size.
const est = (o: Opts) => ({ w: (o.brand ? 58.3 : 0) + 210.7 + (o.h12 ? 32.7 : 0), h: o.day || o.date ? 56 : 42 })
export const size = (o: Opts, face = est(o)) => ({ w: Math.ceil((face.w + PAD * 2) * o.scale * K), h: Math.ceil((face.h + PAD * 2) * o.scale * K) })

function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { let t = 0; const tick = () => { setNow(Date.now()); t = window.setTimeout(tick, 1000 - (Date.now() % 1000)) }; t = window.setTimeout(tick, 1000 - (Date.now() % 1000)); return () => clearTimeout(t) }, [])
  return now
}
// BC moved to permanent UTC-7 in Nov 2026; tzdata in browsers/OBS CEF may still apply PST, so pin it to a fixed UTC-7 zone.
const ALIAS: Record<string, { zone: string; abbr: string; name: string }> = { 'America/Vancouver': { zone: 'Etc/GMT+7', abbr: 'UTC-7', name: 'Vancouver (BC)' } }
export const realTz = (tz: string) => ALIAS[tz]?.zone ?? tz
const tzLabel = (tz: string, now: number) => tz === 'UTC' ? 'UTC' : ALIAS[tz] ? ALIAS[tz].abbr : (new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' }).formatToParts(now).find(p => p.type === 'timeZoneName')?.value ?? tz)

// Fixed-width digit cells keep the clock's width constant every second, so the OBS layer size is exact.
const D = ({ s }: { s: string }) => <>{[...s].map((c, i) => <span key={i} className="inline-block w-[.6em] text-center">{c}</span>)}</>
export function ClockFace({ o }: { o: Opts }) {
  const now = useNow()
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: realTz(o.tz), hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: o.h12 }).formatToParts(now).map(p => [p.type, p.value]))
  const dateStr = new Intl.DateTimeFormat('en-GB', { timeZone: realTz(o.tz), weekday: 'short', day: '2-digit', month: 'short' }).format(now)
  const day = now >= START && now <= END ? `Day ${Math.floor((now - START) / 864e5) + 1}` : now < START ? 'Pre-event' : null
  const dark = o.theme === 'dark'
  const sub = [o.day && day, o.date && dateStr].filter(Boolean).join('  /  ')
  // Panel opacity scales only the backgrounds and shadow; text stays fully opaque. At 1 the classes alone render, unchanged.
  const a = o.opacity, fade = a !== 1
  const panel = fade ? { backgroundColor: dark ? `rgba(21,23,43,${0.9 * a})` : `rgba(239,239,239,${0.94 * a})`, boxShadow: `0 2px 10px rgba(0,0,0,${(dark ? 0.53 : 0.27) * a})` } : undefined
  const brandBg = fade ? { backgroundColor: `rgba(26,33,96,${a})` } : undefined
  return <div data-testid="clock" style={panel}
    className={`inline-flex items-stretch rounded-md overflow-hidden ${dark ? 'bg-[#15172bE6] text-white shadow-[0_2px_10px_#0008]' : 'bg-[#EFEFEFF0] text-ink shadow-[0_2px_10px_#0004]'} ring-1 ${dark ? 'ring-white/10' : 'ring-ink/15'}`}>
    {o.brand && <div data-testid="brand" style={brandBg} className={`flex items-center px-3 ${dark ? 'bg-[#1A2160]' : 'bg-ink text-white'}`}><span className="font-display italic font-bold text-[17px] tracking-wide text-cyan [text-shadow:0_0_8px_#5FD0F780]">DV<span className="text-white">2</span></span></div>}
    <div className="flex flex-col justify-center items-start px-3 py-1.5">
      <div className="flex items-baseline gap-2 leading-none">
        <span className="font-display font-bold text-[30px] tracking-wide whitespace-nowrap"><D s={parts.hour} />:<D s={parts.minute} /><span className={dark ? 'text-cyan' : 'text-sky'}>:<D s={parts.second} /></span></span>
        {o.h12 && <span data-testid="ampm" className="inline-block w-[1.9em] font-display font-bold text-[13px] uppercase">{parts.dayPeriod}</span>}
        <span className={`inline-block w-[5.2em] whitespace-nowrap font-label font-extrabold text-[11px] tracking-[.14em] ${dark ? 'text-white/70' : 'text-ink/70'}`} data-testid="tz">{tzLabel(o.tz, now)}</span>
      </div>
      {sub && <div data-testid="sub" className={`mt-1 whitespace-nowrap font-label font-extrabold text-[10px] tracking-[.14em] uppercase leading-none ${dark ? 'text-white/55' : 'text-ink/55'}`}>{sub}</div>}
    </div>
  </div>
}

const track = (n: string, props: Record<string, string>) => { try { (window as any).plausible?.(n, { props }) } catch {} }

// Settings sources, lowest to highest priority: legacy path (/widget/clock/tz-Europe~London,scale-1.5),
// fragment (#tz=..., a backup on the OBS drag link), then the query string.
const fromPath = () => { const q = new URLSearchParams(); const seg = location.pathname.replace(/^\/widget\/clock\/?/, '').replace(/\/$/, '')
  for (const part of seg ? seg.split(',') : []) { const i = part.indexOf('-'); if (i > 0) q.set(part.slice(0, i), decodeURIComponent(part.slice(i + 1)).replace(/~/g, '/')) }
  for (const src of [location.hash.slice(1), location.search]) for (const [k, v] of new URLSearchParams(src)) if (!k.startsWith('layer-')) q.set(k, v)
  return q }

export function WidgetClock() {
  const o = useMemo(() => parse(fromPath()), [])
  useEffect(() => { document.documentElement.style.background = 'transparent'; document.body.style.background = 'transparent'; document.title = 'DistrictV Clock'; track('Clock Loaded', { obs: (window as any).obsstudio ? 'yes' : 'no', tz: o.tz, scale: String(o.scale), opacity: String(o.opacity) }) }, [])
  useLayoutEffect(() => { for (const el of [document.documentElement, document.body]) { el.style.margin = '0'; el.style.overflow = 'hidden' } }, [])
  return <Scaled o={o} />
}
// CSS zoom (not transform) so the layout box grows with the visual size and nothing gets clipped.
const Scaled = ({ o }: { o: Opts }) => <div style={{ zoom: o.scale * K, padding: PAD, width: 'max-content' }}><ClockFace o={o} /></div>

const ZONES = ['UTC', 'Europe/London', 'America/Los_Angeles', 'America/Vancouver', 'America/Chicago', 'America/New_York', 'Asia/Tokyo', 'Asia/Manila', 'Australia/Sydney', 'Europe/Berlin']
export function WidgetConfig() {
  const [o, setO] = useState<Opts>(() => ({ ...DEF, ...parse(new URLSearchParams(location.search)) }))
  const [copied, setCopied] = useState(false), [vw, setVw] = useState(() => window.innerWidth)
  useEffect(() => { const r = () => setVw(window.innerWidth); addEventListener('resize', r); return () => removeEventListener('resize', r) }, [])
  useEffect(() => { document.title = pageTitle('Stream clock') }, [])
  const meas = useRef<HTMLDivElement>(null), [face, setFace] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => { const el = meas.current; if (!el) return; const m = () => { const r = el.getBoundingClientRect(); setFace({ w: r.width, h: r.height }) }; m(); const ro = new ResizeObserver(m); ro.observe(el); document.fonts?.ready.then(m); return () => ro.disconnect() }, [])
  const { w, h } = size(o, face ?? undefined)
  const qs = query(o).toString(), url = `${location.origin}/widget/clock${qs ? '?' + qs : ''}`
  // OBS removes only layer-* items from a dropped URL (OBSBasic::AddDropURL); the fragment copy is a fallback if a client drops the query.
  const lq = new URLSearchParams(query(o)); lq.set('layer-name', 'DistrictV Clock'); lq.set('layer-width', String(w)); lq.set('layer-height', String(h))
  const drag = `${location.origin}/widget/clock?${String(lq).replace(/\+/g, '%20')}${qs ? '#' + qs : ''}`
  const set = <K extends keyof Opts>(k: K, v: Opts[K]) => setO(p => ({ ...p, [k]: v }))
  const row = 'grid grid-cols-[120px_1fr] items-center gap-3'
  const chip = (on: boolean) => `px-2.5 py-1 text-xs font-display font-medium ${on ? 'bg-cyan text-ink outline-chip' : 'bg-ink/5 hover:bg-ink/10'}`
  return <div className="min-h-screen max-w-3xl mx-auto px-4 py-8">
    <a href="/" className="label text-ink/60 hover:text-ink">DistrictV Season 2 tracker</a>
    <h1 className="mt-2 font-display font-bold italic text-3xl text-tower">Stream clock</h1>
    <div className="mt-6 checker outline-card p-6 flex items-center justify-center min-h-[140px]"><div data-testid="preview" style={{ width: w, height: h, zoom: Math.min(1, (Math.min(vw, 768) - 88) / w), overflow: 'hidden' }}><Scaled o={o} /></div></div>
    <div aria-hidden style={{ position: 'absolute', left: -9999, top: 0, visibility: 'hidden' }}><div ref={meas} style={{ width: 'max-content' }}><ClockFace o={o} /></div></div>
    <div className="mt-6 grid gap-3 text-sm">
      <div className={row}><span className="label text-ink/60">Time zone</span><select value={o.tz} onChange={e => set('tz', e.target.value)} className="bg-white outline-chip px-2 py-1 font-display">{ZONES.map(z => <option key={z} value={z}>{ALIAS[z]?.name ?? z}</option>)}</select></div>
      <div className={row}><span className="label text-ink/60">Size</span><div className="flex gap-1.5">{[0.75, 1, 1.5, 2].map(s => <button key={s} className={chip(o.scale === s)} onClick={() => set('scale', s)}>{s}x</button>)}</div></div>
      <div className={row}><span className="label text-ink/60">Theme</span><div className="flex gap-1.5">{(['dark', 'light'] as const).map(t => <button key={t} className={chip(o.theme === t)} onClick={() => set('theme', t)}>{t === 'dark' ? 'Dark' : 'Light'}</button>)}</div></div>
      <div className={row}><span className="label text-ink/60">Format</span><div className="flex gap-1.5"><button className={chip(!o.h12)} onClick={() => set('h12', false)}>24h</button><button className={chip(o.h12)} onClick={() => set('h12', true)}>12h</button></div></div>
      <div className={row}><span className="label text-ink/60">Show</span><div className="flex gap-1.5 flex-wrap">
        <button className={chip(o.brand)} onClick={() => set('brand', !o.brand)}>Logo</button>
        <button className={chip(o.day)} onClick={() => set('day', !o.day)}>Event day</button>
        <button className={chip(o.date)} onClick={() => set('date', !o.date)}>Date</button></div></div>
      <div className={row}><span className="label text-ink/60">Background</span><div className="flex gap-1.5 flex-wrap" data-testid="opacity">{[1, 0.75, 0.5, 0.25, 0].map(v => <button key={v} className={chip(o.opacity === v)} onClick={() => set('opacity', v)}>{v * 100}%</button>)}</div></div>
    </div>
    <div className="mt-6 bg-white outline-card p-4 grid gap-3">
      <div className="flex items-start gap-2"><code data-testid="widget-url" className="flex-1 min-w-0 break-all text-xs bg-ink/5 px-2 py-1.5">{url}</code>
        <button data-testid="copy" onClick={() => navigator.clipboard.writeText(url).then(() => { track('Clock URL Copied', { tz: o.tz, scale: String(o.scale) }); setCopied(true); setTimeout(() => setCopied(false), 1500) })} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 bg-ink text-white text-xs font-display font-bold">{copied ? <Check weight="bold" /> : <Copy weight="bold" />}{copied ? 'Copied' : 'Copy URL'}</button></div>
      <div className="flex items-center gap-3 flex-wrap">
        <a data-testid="obs-drag" href={drag} draggable onDragStart={() => track('Clock Dragged to OBS', { tz: o.tz, scale: String(o.scale) })} onClick={e => e.preventDefault()} className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cyan text-ink outline-chip text-xs font-display font-bold cursor-grab"><DotsSixVertical weight="bold" />DistrictV Clock</a>
        <span className="text-xs text-ink/70">Drag this into your OBS scene to add it as a browser source.</span></div>
      <ol className="text-xs text-ink/75 list-decimal pl-4 grid gap-1">
        <li>Or in OBS: Sources, then +, then Browser. Paste the URL.</li>
        <li>Set width {w} and height {h}. Leave custom CSS as it is; the background is transparent.</li>
        <li>Place it anywhere on your layout. <a href={url} target="_blank" rel="noreferrer" className="underline inline-flex items-center gap-0.5">Open the clock<ArrowSquareOut size={11} /></a></li>
      </ol>
    </div>
  </div>
}
