// /timeline: swimlane Gantt of stream history (/api/streams). One lane per VTuber, bars link to the VOD.
// URL state: view=all (default: day), day=1..12, z=zoom multiple of "fit to width" , q, g. Only DistrictV-matched streams are shown (legacy dv param is dropped).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Broadcast, Play, ArrowSquareOut, Clock, Users, MagnifyingGlassPlus, MagnifyingGlassMinus, ArrowsCounterClockwise, CalendarBlank, GlobeHemisphereWest, CircleNotch, TwitchLogo } from '@phosphor-icons/react'
import { ChipScroller, SearchBox, SiteNav, chip } from './App'
import { pageTitle } from './site'

type S = { id: string; pid: string; vtuber: string | null; character: string | null; group: string | null; avatar: string | null; platform: string; title: string | null; url: string; start: string; end: string | null; duration: number | null; peak: number | null; status: 'live' | 'ended'; is_districtv: boolean; matched_by: string | null }
type Bar = S & { a: number; b: number }
type Lane = { pid: string; vtuber: string; character: string | null; group: string; avatar: string | null; bars: Bar[]; first: number }
const EV = Date.parse('2026-11-03T23:00:00Z'), EV_END = Date.parse('2026-11-15T08:00:00Z'), H = 36e5, DAY = 24 * H, DAYS = 12
const RH = 40, AXIS = 34, MAX_PPH = 1600, STEPS = [0.25, 0.5, 1, 2, 3, 6, 12, 24].map(x => x * H), INDIE = 'Unaffiliated'
const dayOf = (t: number) => Math.max(1, Math.min(DAYS, Math.floor((t - EV) / DAY) + 1))
const hm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
const md = (t: number) => new Date(t).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
const fmtDur = (s: number) => { const t = Math.max(0, Math.round(s)), h = Math.floor(t / 3600); let m = Math.round((t % 3600) / 60); if (m === 60) return `${h + 1}h 00m`; return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m` }
const tzLabel = (() => { const o = -new Date().getTimezoneOffset(), h = Math.trunc(o / 60), m = Math.abs(o % 60); return 'UTC' + (o >= 0 ? '+' : '-') + Math.abs(h) + (m ? ':' + String(m).padStart(2, '0') : '') })()
const clean = (x: string | null) => (x ?? '').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/gu, '').replace(/\s{2,}/g, ' ').trim() // titles are streamer-written; keep the UI emoji-free
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))

type St = { view: 'day' | 'all'; day: number; z: number; q: string; g: string }
const readUrl = (now: number): St => { const u = new URLSearchParams(location.search), d = Number(u.get('day')), z = Number(u.get('z'))
  return { view: u.get('view') === 'all' ? 'all' : 'day', day: d >= 1 && d <= DAYS ? Math.floor(d) : dayOf(now), z: z >= 1 ? z : 1, q: u.get('q') ?? '', g: u.get('g') ?? 'All' } }
const writeUrl = (s: St) => { const u = new URL(location.href), p = u.searchParams
  const set = (k: string, v: string | null) => v == null ? p.delete(k) : p.set(k, v)
  set('view', s.view === 'all' ? 'all' : null); set('day', s.view === 'day' ? String(s.day) : null)
  set('z', s.z > 1.001 ? String(Math.round(s.z * 100) / 100) : null); set('dv', null); set('q', s.q || null); set('g', s.g !== 'All' ? s.g : null)
  const next = u.pathname + u.search; if (next !== location.pathname + location.search) history.replaceState(null, '', next) }

function useStreams() {
  const [list, setList] = useState<S[] | null>(null)
  useEffect(() => { let t = 0, dead = false
    const load = () => fetch('/api/streams?dv=1', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => { if (!dead && Array.isArray(j?.streams)) setList(j.streams) }).catch(() => { if (!dead) setList(l => l ?? []) }).finally(() => { if (!dead) t = window.setTimeout(load, 60_000) })
    load(); return () => { dead = true; clearTimeout(t) } }, [])
  return list
}
function useNow() { const [n, setN] = useState(Date.now()); useEffect(() => { const i = setInterval(() => setN(Date.now()), 30_000); return () => clearInterval(i) }, []); return n }
function useWidth<T extends HTMLElement>() { const ref = useRef<T>(null), [w, setW] = useState(0)
  useLayoutEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect() }, [])
  return [ref, w] as const }

function Ini({ name }: { name: string }) { return <span className="grid place-items-center w-7 h-7 shrink-0 bg-tower/15 text-tower font-display font-bold text-[11px]">{name.replace(/[^A-Za-z ]/g, '').split(' ').map(w => w[0]).join('').slice(0, 2) || '?'}</span> }
function LaneAvatar({ l }: { l: Lane }) { const [bad, setBad] = useState(false)
  return bad || !l.avatar ? <Ini name={l.vtuber} /> : <img src={l.avatar} alt="" width={28} height={28} loading="lazy" onError={() => setBad(true)} className="w-7 h-7 object-cover shrink-0 bg-tower" /> }

function Tip({ s, x, y, open, enter, leave }: { s: Bar; x: number; y: number; open: boolean; enter: () => void; leave: () => void }) {
  const ref = useRef<HTMLDivElement>(null), [pos, setPos] = useState({ left: x, top: y + 14 })
  useLayoutEffect(() => { const h = ref.current?.offsetHeight ?? 0, w = 286; setPos({ left: clamp(x - w / 2, 8, innerWidth - w - 8), top: y + h + 16 > innerHeight ? Math.max(8, y - h - 40) : y + 14 }) }, [x, y, s.id])
  const live = s.status === 'live'
  return <div ref={ref} role="dialog" aria-label="Stream details" data-testid="tip" data-state={open ? 'open' : 'closed'} onMouseEnter={enter} onMouseLeave={leave} style={pos} className={`fixed z-50 w-[280px] bg-[#1C1F3A] text-white outline-card px-3 py-2.5 text-xs transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none ${open ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 pointer-events-none'}`}>
    <div className="label text-white/70 truncate">{s.vtuber}{s.character ? ' · ' + s.character.split('/')[0] : ''}</div>
    <div data-testid="tip-title" className="font-semibold text-[13px] my-1.5 break-words">{s.title}</div>
    <div className="flex items-center gap-1.5 tabular-nums"><Clock size={13} weight="bold" /><span data-testid="tip-time">{md(s.a)} {hm(s.a)} – {live ? 'now' : hm(s.b)} {tzLabel}</span></div>
    <div className="flex items-center gap-1.5 tabular-nums mt-0.5"><Broadcast size={13} weight="bold" /><b data-testid="tip-dur">{fmtDur(Math.round((s.b - s.a) / 1000))}</b>{live && <span className="text-[#FF6B85]">and counting</span>}</div>
    {s.peak ? <div className="flex items-center gap-1.5 tabular-nums mt-0.5"><Users size={13} weight="bold" /><span data-testid="tip-peak">Peak {s.peak.toLocaleString()} viewers</span></div> : null}
    <a href={s.url} target="_blank" rel="noreferrer" data-testid="tip-link" className={`mt-2 inline-flex items-center gap-1 ${s.platform === 'Twitch' ? 'bg-[#9146FF]' : 'bg-[#FF0033]'} px-2 py-1 font-semibold`}>{s.platform === 'Twitch' ? <TwitchLogo size={12} weight="fill" /> : live ? <Broadcast size={12} weight="fill" /> : <Play size={12} weight="fill" />}{live ? (s.platform === 'Twitch' ? 'Watch live on Twitch' : 'Watch live') : s.platform === 'Twitch' && !/\/videos\//.test(s.url) ? 'Open Twitch channel' : 'Open VOD'}<ArrowSquareOut size={12} weight="bold" /></a>
  </div>
}

export default function Timeline() {
  const now = useNow(), list = useStreams()
  useEffect(() => { document.title = pageTitle('Timeline') }, [])
  const [st, setSt] = useState<St>(() => readUrl(Date.now()))
  const set = useCallback((p: Partial<St>) => setSt(s => ({ ...s, ...p })), [])
  useEffect(() => writeUrl(st), [st])
  const [tip, setTipRaw] = useState<{ s: Bar; x: number; y: number } | null>(null), [tipOpen, setTipOpen] = useState(false)
  // Tooltip: opens on hover (pointer) / tap (touch) / focus; hover hides ~140ms after the pointer leaves both the bar and
  // the tooltip (moving into the tooltip cancels it). Fades 150ms; prefers-reduced-motion skips the fade.
  const tipT = useRef(0), tipT2 = useRef(0)
  const setTip = useCallback((t: { s: Bar; x: number; y: number } | null, delay = 0) => {
    clearTimeout(tipT.current); clearTimeout(tipT2.current)
    if (t) { setTipRaw(t); requestAnimationFrame(() => setTipOpen(true)); return }
    tipT.current = window.setTimeout(() => { setTipOpen(false); tipT2.current = window.setTimeout(() => setTipRaw(null), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160) }, delay) }, [])
  const keepTip = () => { clearTimeout(tipT.current); clearTimeout(tipT2.current); setTipOpen(true) }
  const scRef = useRef<HTMLDivElement>(null), [wrapRef, wrapW] = useWidth<HTMLDivElement>()
  const [scroll, setScroll] = useState({ x: 0, y: 0, h: 800 })
  const LW = wrapW && wrapW < 640 ? 112 : 208

  // Window + scale
  const nowC = clamp(now, EV + H, EV_END)
  const [t0, t1] = st.view === 'day' ? [EV + (st.day - 1) * DAY, EV + st.day * DAY] : [EV, Math.min(EV_END, Math.max(EV + DAY + 2 * H, Math.ceil(nowC / H) * H + H))]
  const trackW0 = Math.max(240, wrapW - LW - 2), fitPph = trackW0 / ((t1 - t0) / H), zMax = Math.max(1, MAX_PPH / fitPph), z = clamp(st.z, 1, zMax)
  const pph = fitPph * z, trackW = Math.round(trackW0 * z), X = (t: number) => (clamp(t, t0, t1) - t0) / H * pph

  // Data
  const all = useMemo(() => (list ?? []).map(s => ({ ...s, title: clean(s.title), a: Date.parse(s.start), b: s.end ? Date.parse(s.end) : now })).filter(s => Number.isFinite(s.a)), [list, now])
  const pool = useMemo(() => all.filter(s => s.is_districtv && s.a < t1 && s.b > t0), [all, t0, t1])
  const lanesAll = useMemo(() => { const m = new Map<string, Lane>()
    for (const s of pool) { const l = m.get(s.pid) ?? { pid: s.pid, vtuber: s.vtuber ?? s.pid, character: s.character, group: s.group ?? INDIE, avatar: s.avatar, bars: [], first: Infinity }; l.bars.push(s); l.first = Math.min(l.first, s.a); m.set(s.pid, l) }
    return [...m.values()].sort((a, b) => a.first - b.first || a.vtuber.localeCompare(b.vtuber)) }, [pool])
  const qn = st.q.trim().toLowerCase()
  const matchQ = (l: Lane) => !qn || [l.vtuber, l.character ?? '', ...l.bars.map(b => b.title ?? '')].join(' ').toLowerCase().includes(qn)
  const groups = useMemo(() => { const c = new Map<string, number>(); for (const l of lanesAll) if (matchQ(l)) c.set(l.group, (c.get(l.group) ?? 0) + 1); return [...c].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])) }, [lanesAll, qn]) // eslint-disable-line
  const lanes = useMemo(() => lanesAll.filter(l => matchQ(l) && (st.g === 'All' || l.group === st.g)), [lanesAll, qn, st.g]) // eslint-disable-line
  const dayCount = useMemo(() => Array.from({ length: DAYS }, (_, i) => new Set(all.filter(s => s.is_districtv && s.a < EV + (i + 1) * DAY && s.b > EV + i * DAY).map(s => s.pid)).size), [all])

  // Zoom, anchored on a viewport x (px from the scroller's left edge); default anchor = centre of the track area
  const pending = useRef<{ t: number; ax: number } | null>(null)
  const zoomTo = useCallback((nz: number, ax?: number) => { const el = scRef.current; if (!el) return
    const a = ax ?? LW + (el.clientWidth - LW) / 2, cz = clamp(nz, 1, zMax); if (Math.abs(cz - z) < 1e-4) return
    pending.current = { t: t0 + (el.scrollLeft + a - LW) / pph * H, ax: a }; set({ z: cz }) }, [LW, zMax, z, t0, pph, set])
  useLayoutEffect(() => { const el = scRef.current, p = pending.current; if (!el || !p) return; pending.current = null
    el.scrollLeft = Math.max(0, (p.t - t0) / H * pph + LW - p.ax); setScroll(s => ({ ...s, x: el.scrollLeft })) }, [pph, t0, LW])
  const zoomRef = useRef(zoomTo); zoomRef.current = zoomTo; const zRef = useRef(z); zRef.current = z
  useEffect(() => { const el = scRef.current; if (!el) return
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = el.getBoundingClientRect(); zoomRef.current(zRef.current * Math.exp(-clamp(e.deltaY, -50, 50) * 0.01), e.clientX - r.left) }
    let pinch: { d: number; z: number } | null = null
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)
    const ts = (e: TouchEvent) => { if (e.touches.length === 2) pinch = { d: dist(e.touches), z: zRef.current } }
    const tm = (e: TouchEvent) => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const r = el.getBoundingClientRect(), cx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left; zoomRef.current(pinch.z * dist(e.touches) / pinch.d, cx) }
    const te = (e: TouchEvent) => { if (e.touches.length < 2) pinch = null }
    const gs = (e: Event) => e.preventDefault() // Safari trackpad gesture events: ctrl+wheel handles the zoom
    el.addEventListener('wheel', wheel, { passive: false }); el.addEventListener('touchstart', ts, { passive: true }); el.addEventListener('touchmove', tm, { passive: false }); el.addEventListener('touchend', te); el.addEventListener('gesturestart', gs)
    return () => { el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', ts); el.removeEventListener('touchmove', tm); el.removeEventListener('touchend', te); el.removeEventListener('gesturestart', gs) } }, [list === null])
  const onKey = (e: React.KeyboardEvent) => { if (e.target instanceof HTMLInputElement) return; if (e.key === '+' || e.key === '=') zoomTo(z * 1.5); else if (e.key === '-') zoomTo(z / 1.5); else if (e.key === '0') zoomTo(1) }
  // Day view opens at the start of the day; all-days view opens on "now"
  const firstScroll = useRef(`${st.view}:${st.day}`)
  useLayoutEffect(() => { const el = scRef.current; if (!el || !wrapW) return; const k = `${st.view}:${st.day}`
    if (firstScroll.current === k && el.dataset.init) return; firstScroll.current = k; el.dataset.init = '1'
    el.scrollLeft = st.view === 'all' || (now > t0 && now < t1 && z > 1) ? Math.max(0, X(now) - (el.clientWidth - LW) * 0.7) : 0 }, [st.view, st.day, wrapW, list === null]) // eslint-disable-line

  // Visible window (virtualised rows + ticks)
  const onScroll = () => { const el = scRef.current; if (el) setScroll({ x: el.scrollLeft, y: el.scrollTop, h: el.clientHeight }); if (tip) setTip(null) }
  const r0 = Math.max(0, Math.floor((scroll.y - AXIS) / RH) - 8), r1 = Math.min(lanes.length, Math.ceil((scroll.y + scroll.h) / RH) + 8)
  const vx0 = scroll.x - 200, vx1 = scroll.x + (wrapW || 1440) + 200
  const step = STEPS.find(s => s / H * pph >= 64) ?? DAY
  const ticks: number[] = []; for (let t = t0 + Math.max(0, Math.floor(vx0 / pph * H / step)) * step; t <= t1 && X(t) <= vx1; t += step) ticks.push(t)
  const bounds = Array.from({ length: DAYS + 1 }, (_, i) => EV + i * DAY).filter(t => t > t0 && t < t1)
  const minor = step >= DAY ? 6 * H : step <= H ? step : H // gridline spacing
  const gridBg = `repeating-linear-gradient(90deg, rgba(26,33,96,.07) 0 1px, transparent 1px ${minor / H * pph}px)`

  const showTip = (s: Bar, e: React.MouseEvent | React.PointerEvent, el: HTMLElement) => { const r = el.getBoundingClientRect(); setTip({ s, x: e.clientX || r.left + r.width / 2, y: r.bottom }) }
  useEffect(() => { const h = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest('[data-testid="tip"],[data-bar]')) setTip(null) }; document.addEventListener('click', h); return () => document.removeEventListener('click', h) }, [])
  const hover = typeof matchMedia !== 'undefined' && matchMedia('(hover:hover)').matches
  const curDay = dayOf(now), nowIn = now > t0 && now < t1
  const zBtn = 'grid place-items-center w-8 h-8 bg-white text-tower outline-chip hover:bg-cyan hover:text-ink disabled:opacity-35 disabled:pointer-events-none'

  return <div className="min-h-screen" onKeyDown={onKey}>
    <header className="paper text-ink"><SiteNav sub="Stream timeline" /></header>
    <main ref={wrapRef} className="max-w-7xl mx-auto px-4 pt-5 pb-10">
      <h1 className="font-display italic font-bold text-tower text-2xl md:text-3xl uppercase">Stream timeline</h1>
      <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink/65">
        <span className="inline-flex items-center gap-1.5"><CalendarBlank size={14} weight="bold" className="text-tower" />Nov 3 23:00 – Nov 15 08:00 UTC</span>
        <span className="inline-flex items-center gap-1.5"><GlobeHemisphereWest size={14} weight="bold" className="text-tower" />Times in {Intl.DateTimeFormat().resolvedOptions().timeZone} ({tzLabel})</span>
        {list && <span data-testid="summary" className="inline-flex items-center gap-1.5"><Broadcast size={14} weight="bold" className="text-tower" />{(n => `${n} ${n === 1 ? 'stream' : 'streams'}`)(pool.filter(s => lanes.some(l => l.pid === s.pid)).length)} · {lanes.length} {lanes.length === 1 ? 'VTuber' : 'VTubers'}</span>}
      </div>

      <div className="sticky top-0 z-30 bg-paper py-3 mt-3 space-y-2 border-b border-ink/10">
        <div className="flex gap-2 items-center">
          <SearchBox value={st.q} onChange={q => set({ q })} placeholder="Find a VTuber, character or title" />
        </div>
        <ChipScroller label="view">
          <button data-chip="view" data-value="all" aria-pressed={st.view === 'all'} onClick={() => set({ view: 'all', z: 1 })} className={chip(st.view === 'all')}>All days so far</button>
          <span className="w-px bg-ink/20 mx-1 shrink-0" />
          {Array.from({ length: DAYS }, (_, i) => i + 1).map(d => <button key={d} data-chip="day" data-value={d} aria-pressed={st.view === 'day' && st.day === d} disabled={d > curDay} onClick={() => set({ view: 'day', day: d, z: 1 })} className={chip(st.view === 'day' && st.day === d) + (d > curDay ? ' opacity-35' : '')}>Day {d}{d <= curDay && <span className="opacity-60"> {dayCount[d - 1]}</span>}</button>)}
        </ChipScroller>
        <ChipScroller label="groups">
          {[['All', groups.reduce((n, g) => n + g[1], 0)] as [string, number], ...groups].map(([x, n]) => <button key={x} data-chip="agency" data-value={x} data-count={n} aria-pressed={st.g === x} onClick={() => set({ g: x })} className={chip(st.g === x)}>{x} <span className="opacity-60">{n}</span></button>)}
        </ChipScroller>
      </div>

      {!list ? <div role="status" aria-label="Loading" className="mt-10 grid place-items-center text-tower"><CircleNotch size={28} weight="bold" className="animate-spin" /></div> : <>
      <div data-testid="zoom-bar" className="mt-3 flex justify-end gap-1" role="group" aria-label="Zoom">
        <button data-testid="zoom-out" aria-label="Zoom out" title="Zoom out (-)" disabled={z <= 1.001} onClick={() => zoomTo(z / 1.5)} className={zBtn}><MagnifyingGlassMinus size={16} weight="bold" /></button>
        <button data-testid="zoom-reset" aria-label="Reset zoom" title="Reset zoom (0)" disabled={z <= 1.001} onClick={() => zoomTo(1)} className={zBtn}><ArrowsCounterClockwise size={16} weight="bold" /></button>
        <button data-testid="zoom-in" aria-label="Zoom in" title="Zoom in (+)" disabled={z >= zMax - 0.001} onClick={() => zoomTo(z * 1.5)} className={zBtn}><MagnifyingGlassPlus size={16} weight="bold" /></button>
      </div>
      <div ref={scRef} data-testid="scroller" data-z={z.toFixed(3)} data-pph={pph.toFixed(2)} data-step={step / 6e4} tabIndex={0} aria-label="Stream timeline, ctrl+scroll or pinch to zoom" onScroll={onScroll}
        className="mt-1.5 relative overflow-auto overscroll-x-contain bg-paper outline-card focus:outline-none" style={{ height: Math.min(AXIS + lanes.length * RH + 14, Math.max(360, (typeof innerHeight === 'number' ? innerHeight : 900) - 140)), touchAction: 'pan-x pan-y' }}>
        <div className="relative" style={{ width: LW + trackW, height: AXIS + lanes.length * RH }}>
          <div className="sticky top-0 z-20 flex bg-paper border-b-2 border-ink" style={{ height: AXIS, width: LW + trackW }}>
            <div className="sticky left-0 z-10 shrink-0 bg-paper border-r-2 border-ink flex items-end pb-1.5 pl-2.5 label text-ink/70" style={{ width: LW }}>{st.view === 'day' ? `Day ${st.day}${LW > 150 ? ' · ' + md(t0) : ''}` : 'Days 1 – ' + dayOf(t1 - 1)}</div>
            <div data-testid="axis" className="relative" style={{ width: trackW }}>
              {ticks.filter(t => X(t) - scroll.x > 18 && X(t) < trackW - 16).map(t => <span key={t} data-tick={t} className="absolute bottom-1 -translate-x-1/2 font-display font-bold text-[11px] text-tower tabular-nums whitespace-nowrap" style={{ left: X(t) }}>{step >= DAY ? md(t) : hm(t)}</span>)}
              {bounds.map(t => <span key={'d' + t} data-day-mark={dayOf(t)} className="absolute top-0.5 translate-x-1 label text-[9px] bg-tower text-white px-1" style={{ left: X(t) }}>Day {dayOf(t)}</span>)}
            </div>
          </div>
          {bounds.map(t => <div key={'b' + t} aria-hidden className="absolute bottom-0 w-0.5 bg-tower/45 z-[1] pointer-events-none" style={{ left: LW + X(t), top: AXIS }} />)}
          {nowIn && <div data-testid="now" aria-hidden className="absolute bottom-0 w-0.5 bg-[#FF0033] z-[6] pointer-events-none" style={{ left: LW + X(now), top: 0 }}><span className="absolute top-1 left-1 label text-[9px] text-[#FF0033]">Now</span></div>}
          {lanes.slice(r0, r1).map((l, k) => { const i = r0 + k
            return <div key={l.pid} data-lane={l.pid} className={`absolute left-0 flex ${i % 2 ? 'bg-white/50' : ''}`} style={{ top: AXIS + i * RH, height: RH, width: LW + trackW }}>
              <div className="sticky left-0 z-10 shrink-0 flex items-center gap-2 pl-2.5 pr-2 bg-paper border-r-2 border-ink min-w-0" style={{ width: LW }}>
                <LaneAvatar l={l} /><div className="min-w-0"><b className="block font-display font-bold text-[13px] leading-tight truncate">{l.vtuber}</b>{LW > 150 && l.character && <small className="block text-[11px] text-ink/55 truncate">{l.character.split('/')[0]}</small>}</div>
              </div>
              <div className="relative border-b border-ink/[.08]" style={{ width: trackW, backgroundImage: gridBg, backgroundPosition: `${(-(t0 - EV) % minor) / H * pph}px 0` }}>
                {l.bars.filter(s => X(s.b) >= vx0 - LW && X(s.a) <= vx1).map(s => { const x = X(s.a), w = Math.max(6, X(s.b) - x), live = s.status === 'live', pad = clamp(scroll.x - x, 0, Math.max(0, w - 90)) // keep the label in view when the bar starts off-screen
                  return <a key={s.id} data-bar={s.id} data-status={s.status} href={s.url} target="_blank" rel="noreferrer" aria-label={`${l.vtuber}: ${s.title ?? 'stream'}, ${hm(s.a)}, ${fmtDur(Math.round((s.b - s.a) / 1000))}`}
                    onMouseEnter={e => hover && showTip(s, e, e.currentTarget)} onMouseLeave={() => hover && setTip(null, 140)} onFocus={e => { const r = e.currentTarget.getBoundingClientRect(); setTip({ s, x: r.left + r.width / 2, y: r.bottom }) }}
                    onClick={e => { if (!hover && tip?.s.id !== s.id) { e.preventDefault(); showTip(s, e, e.currentTarget) } }}
                    className={`absolute top-[7px] h-[26px] flex items-center gap-1 px-1.5 overflow-hidden whitespace-nowrap font-display font-bold text-[11px] tabular-nums shadow-[inset_0_0_0_1.5px_var(--color-ink)] ${live ? 'bg-[#FF0033] text-white' : 'bg-cyan text-ink hover:bg-ice'}`} style={{ left: x, width: w, paddingLeft: 6 + pad }}>
                    {w > 22 && (s.platform === 'Twitch' ? <TwitchLogo size={12} weight="fill" className="shrink-0" data-testid="bar-twitch" /> : live && <Broadcast size={12} weight="fill" className="shrink-0" />)}{w - pad > 74 && <span>{hm(s.a)} · {fmtDur(Math.round((s.b - s.a) / 1000))}</span>}{w - pad > 260 && s.title && <span className="font-body font-semibold opacity-70 truncate">{s.title}</span>}
                  </a> })}
              </div>
            </div> })}
        </div>
        {!lanes.length && <div data-testid="empty" className="sticky left-0 py-10 text-center text-sm text-ink/60" style={{ width: Math.min(wrapW, 1280) }}>No streams match.</div>}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink/65">
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-3.5 h-2.5 bg-cyan shadow-[inset_0_0_0_1.5px_var(--color-ink)]" />Ended, opens the VOD</span>
        <span className="inline-flex items-center gap-1.5"><i className="inline-block w-3.5 h-2.5 bg-[#FF0033] shadow-[inset_0_0_0_1.5px_var(--color-ink)]" />Live now</span>
        <span className="inline-flex items-center gap-1.5"><MagnifyingGlassPlus size={13} weight="bold" className="text-tower" />Ctrl + scroll or pinch to zoom</span>
        <span>Stream data from <a href="https://holodex.net" target="_blank" rel="noreferrer" className="underline">Holodex</a> &amp; <a href="https://www.twitch.tv" target="_blank" rel="noreferrer" className="underline">Twitch</a></span>
      </div></>}
    </main>
    {tip && <Tip s={tip.s} x={tip.x} y={tip.y} open={tipOpen} enter={() => hover && keepTip()} leave={() => hover && setTip(null, 140)} />}
  </div>
}
