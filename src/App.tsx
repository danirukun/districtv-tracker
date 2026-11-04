import type React from 'react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type Data from './data/districtv.json'
import { TwitchLogo, YoutubeLogo, XLogo, ArrowSquareOut, Coffee, ShieldCheck, IdentificationCard, Hash, Broadcast, Airplane, Play, MagnifyingGlass, XCircle, CircleNotch, CaretLeft, CaretRight, Clock, ChartBarHorizontal } from '@phosphor-icons/react'
const W = 'bold' as const
const PlatIcon = ({ p, size = 14 }: { p: string; size?: number }) => p === 'Twitch' ? <TwitchLogo size={size} weight="fill" /> : p === 'YouTube' ? <YoutubeLogo size={size} weight="fill" /> : <Broadcast size={size} weight={W} />
export type D = typeof Data
type P = D['participants'][number]
export type LiveInfo = { platform: string; status: 'live' | 'upcoming'; title?: string; url: string; viewers?: number | null; start?: string | null; also?: { platform: string; url: string; viewers?: number | null }[] }
export type Live = Record<string, LiveInfo>
const fmtViewers = (n: number) => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'K' : String(n)
const START = new Date('2026-11-03T23:00:00Z'), END = new Date('2026-11-15T23:59:59Z') // boarding pass: 03 Nov 3PM PST / 04 Nov 8AM JST; passport expiry 14–15 Nov
const NONE = 'Unaffiliated'
// Normalise for matching: case, accents, 【tags】, "EN"/"ID"/"JP" branch suffixes, punctuation
const norm = (x: string) => x.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ').trim()
const agencyKey = (x: string) => norm(x).replace(/\b(en|id|jp|kr)\b/g, '').replace(/\s+/g, '').replace('にじさんじ', 'nijisanji')
const grp = (p: P) => p.group ?? NONE
const handle = (p: P) => p.x?.split('/').pop()
const plat = { Twitch: 'bg-[#9146FF]', YouTube: 'bg-[#FF0033]', Other: 'bg-tower', Unknown: 'bg-ink/10' } as Record<string, string>
const watchUrl = (p: P) => p.stream.url ?? (p.stream.platform === 'YouTube' && p.stream.label ? `https://www.youtube.com/results?search_query=${encodeURIComponent(p.stream.label)}` : null)

function Spark({ className = '' }) { return <svg viewBox="0 0 20 20" className={className} aria-hidden><path d="M10 0 12 8 20 10 12 12 10 20 8 12 0 10 8 8Z" fill="currentColor" /></svg> }

function Avatar({ p, size = 56 }: { p: P; size?: number }) {
  const [bad, setBad] = useState(false)
  const init = p.vtuber.replace(/[^A-Za-z ]/g, '').split(' ').map(w => w[0]).join('').slice(0, 2) || '?'
  return bad || !p.avatar
    ? <div style={{ width: '100%', height: '100%' }} className="grid place-items-center bg-tower font-display font-bold text-tower shrink-0">{init}</div>
    : <img src={p.avatar} alt="" width={size} height={size} loading="lazy" onError={() => setBad(true)} className="block object-cover bg-tower" style={{ width: '100%', height: '100%' }} />
}

function mrz(p: P, i: number) {
  const up = (x: string | null) => (x ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, '<')
  return [`DV2<<NO${String(i + 1).padStart(3, '0')}<<${up(p.vtuber)}<<${up(p.character)}`, `${up(p.group)}<<${up(p.role)}<<${up(p.stream.platform)}`].flatMap(l => (l.match(/.{1,44}/g) ?? ['']).map(c => c.padEnd(44, '<')))
}
function F({ k, v, accent }: { k: string; v: string | null; accent?: boolean }) {
  if (!v) return null
  return <div className="min-w-0"><dt className="pp-label">{k}</dt><dd className={`truncate font-display font-bold uppercase ${accent ? 'text-[#5B8CFF]' : 'text-white'}`}>{v}</dd></div>
}
function Card({ p, i, live, featured, className = '' }: { p: P; i: number; live?: LiveInfo; featured?: boolean; className?: string }) {
  const lp = live?.status === 'live' ? new Set([live.platform, ...(live.also ?? []).map(x => x.platform)]) : new Set<string>()
  const w = lp.has(p.stream.platform) ? null : watchUrl(p)
  const tag = p.tags?.live[0] ?? p.tags?.general[0]
  const watch = featured && live ? [live, ...(live.also ?? [])].filter(x => /^https:\/\//.test(x.url)) : []
  return <article data-vtuber={p.vtuber} data-live={featured ? p.vtuber : undefined} className={`passport relative text-white min-w-0 overflow-hidden ${className}`}>
    <div className="flex items-start justify-between px-3 pt-2.5">
      <span className="pp-logo">DISTRICT<span className="text-white">V</span></span>
      <span className="pp-label text-right leading-tight">No. {String(i + 1).padStart(3, '0')}<br />Welcome to Los Santos</span>
    </div>
    <div className="grid grid-cols-[88px_1fr] gap-3 px-3 pt-2">
      <div className="pp-photo"><Avatar p={p} size={86}  /></div>
      <dl className="grid grid-cols-1 gap-1.5 text-[13px] min-w-0">
        <div className="min-w-0"><dt className="pp-label">Name</dt><dd className="font-display font-medium uppercase leading-tight text-[#C9D6FF] break-words">{p.vtuber}{p.character && norm(p.character) !== norm(p.vtuber) && <><br /><span>({p.character})</span></>}</dd></div>
        <div className="grid grid-cols-2 gap-2"><F k="Affiliation" v={p.group} accent /><F k="Occupation" v={p.role ? p.role + (p.callSign ? ` · ${p.callSign}` : '') : null} /></div>
      </dl>
    </div>
    {featured && live && <div data-testid="live-layer" className="px-3 pt-2.5">
      {live.title && <p className="text-[12px] leading-snug text-white/75 line-clamp-2" title={live.title}>{live.title}</p>}
      <div className="flex flex-wrap gap-1.5 pt-2 text-xs">{watch.map(x => <a key={x.url} href={x.url} target="_blank" rel="noreferrer" data-testid="live-watch" data-platform={x.platform} className={`${plat[x.platform] ?? 'bg-tower'} px-2 py-1 font-semibold inline-flex items-center gap-1`}><PlatIcon p={x.platform} size={13} />Watch on {x.platform}{x.viewers ? <span className="tabular-nums opacity-80">{fmtViewers(x.viewers)}</span> : null}<ArrowSquareOut size={12} weight={W} /></a>)}</div>
    </div>}
    <div className="flex flex-wrap gap-1.5 px-3 pt-2.5 text-xs whitespace-nowrap">
      {live && !featured && <a href={live.url} target="_blank" rel="noreferrer" data-testid="live-badge" title={live.title} className="live-badge px-2 py-1 font-semibold inline-flex items-center gap-1 bg-[#FF0033] text-white">{live.platform === 'Twitch' ? <TwitchLogo size={12} weight="fill" /> : <Broadcast size={12} weight="fill" />}Live{live.platform === 'Twitch' ? <span className="sr-only"> on Twitch</span> : null}{live.viewers ? <span className="tabular-nums opacity-80">{fmtViewers(live.viewers)}</span> : null}<ArrowSquareOut size={12} weight={W} /></a>}
      {!featured && live?.also?.filter(x => /^https:\/\//.test(x.url)).map(x => <a key={x.url} href={x.url} target="_blank" rel="noreferrer" data-testid="live-also" aria-label={`Also live on ${x.platform}`} className="px-2 py-1 inline-flex items-center bg-[#FF0033] text-white"><PlatIcon p={x.platform} size={12} /></a>)}
      {w ? <a href={w} target="_blank" rel="noreferrer" className={`${plat[p.stream.platform]} px-2 py-1 font-semibold inline-flex items-center gap-1`} title={p.stream.linkSource}><PlatIcon p={p.stream.platform} /> Watch on {p.stream.platform} <ArrowSquareOut size={12} weight={W} /></a>
        : null}
      {p.altStream && !lp.has(p.altStream.platform) && <a href={p.altStream.url ?? undefined} target="_blank" rel="noreferrer" className={`${plat[p.altStream.platform]} px-2 py-1 font-semibold inline-flex items-center gap-1`} aria-label={`Also on ${p.altStream.platform}`}><PlatIcon p={p.altStream.platform} /></a>}
      {!p.altStream && p.platforms && p.platforms.filter(x => x !== p.stream.platform && !lp.has(x)).map(x => <span key={x} className={`${plat[x]} px-2 py-1 inline-flex items-center`} title={`Also streams on ${x}`}><PlatIcon p={x} /></span>)}
      {p.x && <a href={p.x} target="_blank" rel="noreferrer" className="px-2 py-1 bg-white/10 hover:bg-white/20 font-semibold inline-flex items-center gap-1"><XLogo size={12} weight={W} />{handle(p)}</a>}
      {p.idTweet && <a href={p.idTweet} target="_blank" rel="noreferrer" className="px-2 py-1 bg-white/10 hover:bg-white/20 font-semibold inline-flex items-center gap-1"><IdentificationCard size={12} weight={W} />ID</a>}
      {p.staff && <span className="px-2 py-1 bg-[#5B8CFF] text-ink font-semibold inline-flex items-center gap-1"><ShieldCheck size={12} weight={W} />{p.staff}</span>}
    </div>
    {tag && <a href={`https://x.com/search?q=${encodeURIComponent(tag)}&f=live`} target="_blank" rel="noreferrer" className="block px-3 pt-2 text-xs text-[#C9D6FF] hover:text-white truncate"><span className="inline-flex items-center gap-1"><Hash size={12} weight={W} />{tag.slice(1)}</span></a>}
    {(() => { const m = mrz(p, i); return <div className="pp-mrz mt-2.5" aria-hidden style={{ '--n': 44 } as React.CSSProperties}>{m.map((l, j) => <div key={j}>{l}</div>)}</div> })()}
  </article>
}

const pad = (n: number) => String(n).padStart(2, '0')
function useNow() {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { let t: number; const tick = () => { setNow(Date.now()); t = window.setTimeout(tick, 1000 - (Date.now() % 1000)) }; t = window.setTimeout(tick, 1000 - (Date.now() % 1000)); return () => clearTimeout(t) }, [])
  return now
}
function LiveNow({ ps, live }: { ps: P[]; live: Live }) {
  const on = ps.filter(p => live[p.vtuber]?.status === 'live').sort((a, b) => (live[b.vtuber].viewers ?? 0) - (live[a.vtuber].viewers ?? 0))
  const rowRef = useRef<HTMLDivElement>(null)
  // Phones: the row scrolls sideways, so size it to the cards actually in view instead of the tallest card in the list.
  useEffect(() => {
    const row = rowRef.current; if (!row) return
    let raf = 0
    const fit = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      if (getComputedStyle(row).display !== 'flex') { row.style.height = ''; return }
      const r = row.getBoundingClientRect(); let h = 0
      for (const c of Array.from(row.children) as HTMLElement[]) { const b = c.getBoundingClientRect(); if (b.right > r.left + 1 && b.left < r.right - 1) h = Math.max(h, b.height) }
      if (h) row.style.height = `${Math.ceil(h)}px`
    }) }
    fit(); row.addEventListener('scroll', fit, { passive: true }); window.addEventListener('resize', fit)
    const ro = new ResizeObserver(fit); Array.from(row.children).forEach(c => ro.observe(c))
    return () => { cancelAnimationFrame(raf); row.removeEventListener('scroll', fit); window.removeEventListener('resize', fit); ro.disconnect() }
  }, [on.length])
  if (!on.length) return null
  return <section data-testid="live-now" aria-labelledby="live-now-h" className="max-w-7xl mx-auto px-4 pt-6">
    <h2 id="live-now-h" className="section-h flex items-baseline gap-2 uppercase">Live now<span data-testid="live-count" className="tabular-nums text-sm tracking-normal text-ink/50">{on.length}</span></h2>
    <div ref={rowRef} data-testid="live-row" className="mt-3 -mx-4 px-4 flex items-start overflow-y-hidden sm:h-auto! transition-[height] duration-150 motion-reduce:transition-none sm:items-stretch gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 sm:scroll-px-0 sm:mx-0 sm:px-0 sm:overflow-visible sm:grid sm:grid-cols-2 xl:grid-cols-3">
      {on.map(p => <Card key={p.vtuber} p={p} i={ps.indexOf(p)} live={live[p.vtuber]} featured className="snap-start shrink-0 w-[300px] sm:w-auto" />)}
    </div>
  </section>
}
export function ChipScroller({ children, label }: { children: ReactNode; label: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ l: false, r: false })
  const update = () => { const el = ref.current; if (!el) return; const l = el.scrollLeft > 2, r = el.scrollLeft + el.clientWidth < el.scrollWidth - 2; setEdge(e => e.l === l && e.r === r ? e : { l, r }) }
  useEffect(() => { update(); const el = ref.current; if (!el) return; const ro = new ResizeObserver(update); ro.observe(el); Array.from(el.children).forEach(c => ro.observe(c)); return () => ro.disconnect() }, [children])
  const go = (dir: number) => { const el = ref.current; if (el) { const max = el.scrollWidth - el.clientWidth, t = Math.round(el.scrollLeft + dir * el.clientWidth * 0.75); el.scrollTo({ left: t < 8 ? 0 : t > max - 8 ? max : t, behavior: 'smooth' }) } }
  const btn = 'absolute top-0 bottom-1 z-10 grid place-items-center w-7 bg-white text-tower outline-chip hover:bg-cyan hover:text-ink disabled:opacity-0 disabled:pointer-events-none transition-opacity'
  return <div className="relative min-w-0" data-row={label}>
    <div ref={ref} onScroll={update} className={`chip-row flex gap-1.5 overflow-x-auto pb-1 min-w-0 ${edge.l ? 'fade-l' : ''} ${edge.r ? 'fade-r' : ''}`}>{children}</div>
    <button type="button" aria-label={`Scroll ${label} back`} data-chev="left" disabled={!edge.l} onClick={() => go(-1)} className={`${btn} left-0`}><CaretLeft size={14} weight={W} /></button>
    <button type="button" aria-label={`Scroll ${label} forward`} data-chev="right" disabled={!edge.r} onClick={() => go(1)} className={`${btn} right-0`}><CaretRight size={14} weight={W} /></button>
  </div>
}

const PER = 48
const readPage = () => { const n = parseInt(new URLSearchParams(location.search).get('page') ?? '1', 10); return Number.isFinite(n) && n > 0 ? n : 1 }
const pageUrl = (n: number) => { const u = new URL(location.href); u.searchParams.delete('live') /* legacy live filter param */; if (n > 1) u.searchParams.set('page', String(n)); else u.searchParams.delete('page'); return u.pathname + u.search + u.hash }
const pageList = (cur: number, n: number): (number | null)[] => {
  const s = new Set([1, n, cur - 1, cur, cur + 1].filter(x => x >= 1 && x <= n)); if (cur <= 3) [2, 3, 4].forEach(x => x <= n && s.add(x)); if (cur >= n - 2) [n - 3, n - 2, n - 1].forEach(x => x >= 1 && s.add(x))
  const a = [...s].sort((x, y) => x - y); return a.flatMap((x, i) => i && x - a[i - 1] > 1 ? [null, x] : [x])
}
function Pager({ cur, pages, total, go }: { cur: number; pages: number; total: number; go: (n: number) => void }) {
  const btn = 'h-9 min-w-9 px-2 grid place-items-center text-sm font-display font-bold focus-visible:ring-2 ring-cyan outline-none'
  return <nav aria-label={`Cast pages, page ${cur} of ${pages}, ${total} shown`} data-testid="pager" className="mt-5 flex justify-center">
    <div className="flex flex-wrap justify-center items-center gap-1">
      <button type="button" aria-label="Previous page" disabled={cur <= 1} onClick={() => go(cur - 1)} className={`${btn} bg-white text-tower outline-chip hover:bg-cyan hover:text-ink disabled:opacity-35 disabled:pointer-events-none`}><CaretLeft size={14} weight={W} /></button>
      {pageList(cur, pages).map((x, i) => x === null ? <span key={'g' + i} aria-hidden className="w-5 text-center text-ink/40">…</span> :
        <button type="button" key={x} data-page={x} aria-label={`Page ${x}`} aria-current={x === cur ? 'page' : undefined} onClick={() => go(x)} className={`${btn} tabular-nums ${x === cur ? 'bg-cyan text-ink outline-chip' : 'bg-ink/5 hover:bg-ink/10 text-tower'}`}>{x}</button>)}
      <button type="button" aria-label="Next page" disabled={cur >= pages} onClick={() => go(cur + 1)} className={`${btn} bg-white text-tower outline-chip hover:bg-cyan hover:text-ink disabled:opacity-35 disabled:pointer-events-none`}><CaretRight size={14} weight={W} /></button>
    </div>
  </nav>
}

export const chip = (on: boolean) => `px-2.5 py-1 text-xs font-display font-medium whitespace-nowrap ${on ? 'bg-cyan text-ink outline-chip' : 'bg-ink/5 hover:bg-ink/10'}`
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return <label className="relative flex-1 min-w-0"><MagnifyingGlass size={16} weight={W} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink/50 pointer-events-none" /><input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="w-full bg-white pl-9 pr-3 py-2 text-sm outline-none focus:ring-2 ring-cyan" /></label>
}
export function SiteNav({ sub = 'Fan tracker / VTuber GTA RP' }: { sub?: string }) {
  const here = location.pathname.replace(/\/$/, '')
  const link = (href: string) => `inline-flex items-center gap-1.5 shrink-0 hover:text-ink ${here === href ? 'text-ink' : 'text-tower'}`
  return <nav className="border-b-2 border-tower/15"><div className="max-w-7xl mx-auto px-4 h-10 flex items-center justify-between gap-4 label text-ink/70">
    <a href="/" className="text-tower hover:text-ink truncate">District V Season 2<span className="hidden sm:inline text-ink/50"> / {sub}</span></a>
    <div className="flex items-center gap-4 shrink-0">
      <a href="/timeline" aria-current={here === '/timeline' ? 'page' : undefined} className={link('/timeline')}><ChartBarHorizontal weight="bold" size={14} />Timeline</a>
      <a href="/widget" className={link('/widget')}><Clock weight="bold" size={14} />Stream clock</a>
    </div>
  </div></nav>
}
export default function App({ data, live = {}, liveReady = true }: { data: D | null; live?: Live; liveReady?: boolean }) {
  const ps = (data?.participants ?? []) as P[]
  const [q, setQ] = useState(''), [g, setG] = useState('All'), [pf, setPf] = useState('All'), [roleOnly, setRoleOnly] = useState(false), [occ, setOcc] = useState('All')
  const groups = useMemo(() => Object.entries(ps.reduce((a, p) => (a[grp(p)] = (a[grp(p)] ?? 0) + 1, a), {} as Record<string, number>)).sort((a, b) => a[0] === NONE ? 1 : b[0] === NONE ? -1 : b[1] - a[1]), [ps])
  const plats = useMemo(() => Object.entries(ps.reduce((a, p) => (a[p.stream.platform] = (a[p.stream.platform] ?? 0) + 1, a), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]), [ps])
  const occs = useMemo(() => Object.entries(ps.reduce((a, p) => (p.role && (a[p.role] = (a[p.role] ?? 0) + 1), a), {} as Record<string, number>)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(x => x[0]), [ps])
  const roles = useMemo(() => Object.entries(ps.filter(p => p.role).reduce((a, p) => ((a[p.role!] ??= []).push(p), a), {} as Record<string, P[]>)), [ps])
  const match = (p: P, o: { g?: string; pf?: string; role?: boolean; q?: string; occ?: string; } = {}) => {
    const O = o.occ ?? occ, G = o.g ?? g, PF = o.pf ?? pf, R = o.role ?? roleOnly, Q = norm(o.q ?? q)
    return (G === 'All' || agencyKey(grp(p)) === agencyKey(G)) && (PF === 'All' || p.stream.platform === PF) && (!R || !!p.role) && (O === 'All' || p.role === O) &&
      (!Q || norm([p.vtuber, p.character, p.role, p.group, handle(p), p.stream.label, ...(p.tags ? Object.values(p.tags).flat() : [])].join(' ')).includes(Q))
  }
  const shown = ps.filter(p => match(p))
  const [page, setPage] = useState(readPage)
  const listRef = useRef<HTMLDivElement>(null)
  const pages = Math.max(1, Math.ceil(shown.length / PER)), settled = !!data, cur = settled ? Math.min(page, pages) : page
  const visible = shown.slice((cur - 1) * PER, cur * PER)
  useEffect(() => { const f = () => { setPage(readPage()) }; addEventListener('popstate', f); return () => removeEventListener('popstate', f) }, [])
  // Filter change resets to page 1. Done during render (not in an effect) so the clamp effect below never sees the stale page and writes it back.
  const fkey = JSON.stringify([q, g, pf, roleOnly, occ]), [prevKey, setPrevKey] = useState(fkey)
  if (prevKey !== fkey) { setPrevKey(fkey); if (page !== 1) setPage(1) }
  // URL mirrors state: canonical ?page for the current (clamped) page, legacy params dropped. Runs after every page/filter change.
  useEffect(() => { if (!settled) return; if (page !== cur) setPage(cur); const want = pageUrl(cur); if (location.pathname + location.search + location.hash !== want) history.replaceState(history.state, '', want) }, [settled, page, cur, fkey])
  const go = (n: number) => { const t = Math.min(Math.max(1, n), pages); if (t === cur) return; history.pushState(history.state, '', pageUrl(t)); setPage(t)
    const el = listRef.current?.parentElement; if (el) scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - 8), behavior: 'smooth' }) }
  const count = (o: Parameters<typeof match>[1]) => ps.filter(p => match(p, o)).length

  return <div className="min-h-screen">
    <header className="paper relative text-ink">
      <SiteNav />
      <div data-testid="hero" className="max-w-7xl mx-auto px-4 pt-1 pb-2 md:pb-3 flex flex-col items-center text-center">
        <h1 className="w-full flex justify-center"><img src="/logo-art.jpg" alt="District V" className="logo-crop w-full max-w-[560px] [mask-image:radial-gradient(ellipse_at_center,black_60%,transparent_75%)]" /><span className="sr-only">District V Season 2</span></h1>
        <p data-testid="hero-meta" className="-mt-3 sm:-mt-6 md:-mt-8 relative font-display font-bold italic text-tower text-base md:text-lg">November 3 to 15, 2026{data ? <span className="text-ink/60"> · {ps.length} VTubers</span> : null}</p>
      </div>
    </header>

    {liveReady && <LiveNow ps={ps} live={live} />}

    <main className="max-w-7xl mx-auto px-4 py-6 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6">
      <section className="min-w-0">
        <div className="sticky top-0 z-30 bg-paper py-3 isolate space-y-2 border-b border-ink/10">
          <div className="flex gap-2 items-center">
            <SearchBox value={q} onChange={setQ} placeholder="Find a VTuber, character or role" />
            <span data-testid="shown" data-count={shown.length} className="text-xs font-display whitespace-nowrap"><b className="text-tower">{shown.length}</b> shown</span>
          </div>
          <ChipScroller label="platforms">
            {['All', ...plats.map(x => x[0])].map(x => { const n = count({ pf: x }); return <button key={x} data-chip="platform" data-value={x} data-count={n} onClick={() => setPf(x)} className={chip(pf === x) + (n ? '' : ' opacity-40')}>{x} <span className="opacity-60">{n}</span></button> })}
            <span className="w-px bg-ink/20 mx-1" />
            <button data-chip="role" data-count={count({ role: true })} onClick={() => setRoleOnly(!roleOnly)} className={chip(roleOnly)}>Has known role <span className="opacity-60">{count({ role: true })}</span></button>
          </ChipScroller>
          {occs.length > 0 && <ChipScroller label="roles">
            {['All roles', ...occs].map(x => { const v = x === 'All roles' ? 'All' : x, n = count({ occ: v }); return <button key={x} data-chip="occupation" data-value={v} data-count={n} onClick={() => setOcc(v)} className={chip(occ === v) + (n ? '' : ' opacity-40')}>{x} <span className="opacity-60">{n}</span></button> })}
          </ChipScroller>}
          <ChipScroller label="groups">
            {['All', ...groups.map(x => x[0])].map(x => { const n = count({ g: x }); return <button key={x} data-chip="agency" data-value={x} data-count={n} onClick={() => setG(x)} className={chip(g === x) + (n ? '' : ' opacity-40')}>{x} <span className="opacity-60">{n}</span></button> })}
          </ChipScroller>
        </div>
        <div ref={listRef} data-testid="list" className="mt-4 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 scroll-mt-6">{visible.map(p => <Card key={p.vtuber} p={p} i={ps.indexOf(p)} live={live[p.vtuber]} />)}</div>
        {data && pages > 1 && <Pager cur={cur} pages={pages} total={shown.length} go={go} />}
        {!data && <div role="status" aria-label="Loading" className="mt-10 grid place-items-center text-tower"><CircleNotch size={28} weight={W} className="animate-spin" /></div>}
        {data && !shown.length && <div className="mt-8 text-center text-sm text-ink/55">No one matches <b>{[pf !== 'All' && pf, g !== 'All' && g, roleOnly && 'known role', occ !== 'All' && occ, q && `"${q}"`].filter(Boolean).join(' + ')}</b>. <button onClick={() => { setPf('All'); setG('All'); setRoleOnly(false); setOcc('All'); setQ('') }} className="ml-1 px-2 py-1 bg-cyan text-ink font-semibold outline-chip inline-flex items-center gap-1"><XCircle size={14} weight={W} />Clear filters</button></div>}
      </section>

      <aside className="min-w-0 space-y-5 text-sm">
        <section className="bg-white outline-card halftone p-4">
          <h2 className="font-display font-bold italic text-tower uppercase tracking-wide">Where to watch</h2>
          <table className="mt-2 w-full"><tbody>{plats.map(([k, n]) => <tr key={k} className="border-t border-ink/10">
            <td className="py-1.5"><span className="inline-flex items-center gap-2"><span className={`inline-grid place-items-center w-5 h-5 text-white ${plat[k]}`}><PlatIcon p={k} size={12} /></span>{k}</span></td>
            <td className="text-right font-bold font-display">{n}</td>
            <td className="w-24 pl-2"><div className="h-1.5 bg-cyan" style={{ width: `${n / ps.length * 100}%` }} /></td></tr>)}</tbody></table>
        </section>

        <section className="bg-white outline-card p-4">
          <h2 className="font-display font-bold italic text-tower uppercase tracking-wide">Factions & jobs</h2>
          <ul className="mt-2 space-y-2">{roles.map(([r, list]) => <li key={r}>
            <div className="font-display font-bold text-xs uppercase text-cyan">{r} <span className="text-ink/45">{list.length}</span></div>
            <div className="flex flex-wrap gap-1 mt-1">{list.map(p => <span key={p.vtuber} className="px-1.5 py-0.5 bg-ink/5 text-xs">{p.character ?? p.vtuber}</span>)}</div></li>)}</ul>
        </section>

        <section className="boarding outline-card overflow-hidden">
          <div className="bg-[#3D6BE0] text-white px-4 py-2 flex justify-between items-center"><span className="pp-logo !text-white">DV2</span><span className="font-display font-bold tracking-widest text-sm">SANTOS AIR</span></div>
          <div className="px-4 py-3 bg-[#E4E6EC]">
            <div className="pp-label !text-ink/60">To</div>
            <div className="font-display font-bold text-4xl leading-none text-ink inline-flex items-center gap-2"><Airplane size={26} weight="fill" className="text-[#3D6BE0]" />LOS</div><div className="text-xs font-semibold text-ink">Los Santos, SA · GTA V RP</div>
            <table className="mt-3 w-full text-xs text-ink border-t border-ink/20"><tbody>{[
              ['Departs', '03 Nov 2026 · 3PM PST / 6PM EST / 11PM GMT'], ['Arrives (Asia)', '04 Nov 2026 · 12AM CET / 8AM JST'], ['Expiry', '14–15 Nov 2026'], ['Hashtag', '#DistrictV2'],
            ].map(([k, v]) => <tr key={k} className="border-b border-ink/10"><th className="py-1.5 pr-2 text-left font-semibold text-ink/55 whitespace-nowrap align-top">{k}</th><td className="font-bold">{v}</td></tr>)}</tbody></table>
            <div className="barcode mt-3 h-8" aria-hidden />
          </div>
          <a href="https://youtu.be/_bFsxdBlHLs" target="_blank" rel="noreferrer" className="block bg-ink text-paper px-4 py-2 text-xs font-display font-bold"><span className="inline-flex items-center gap-1.5"><Play size={12} weight="fill" />Watch the cinematic trailer<ArrowSquareOut size={12} weight={W} /></span></a>
        </section>
      </aside>
    </main>
    <footer className="max-w-7xl mx-auto px-4 pb-8 text-[11px] text-ink/45"><a href="/widget" className="underline">Stream clock for OBS</a> · <a href="/privacy" className="underline">Privacy</a> · Fan tracker. Data: <a className="underline" href="https://nijien.miraheze.org/wiki/District_V/Characters/Season_2">NijiEN wiki</a> · <a className="underline" href="https://docs.google.com/spreadsheets/d/1Rm9lV5bYBLBk70mRUaKgA9apNxHdJlEOc_6tvAVwgOs/htmlview">community sheet</a> · <a className="underline" href="https://docs.google.com/spreadsheets/d/10OBxxE7SzhUgbmTB21_lIHTa5a0Fh5RdmA9MteU2cK8/htmlview">ID card sheet</a> · <span data-testid="stream-credit">Stream data from <a className="underline" data-testid="holodex" href="https://holodex.net" target="_blank" rel="noopener noreferrer">Holodex</a> &amp; <a className="underline" data-testid="twitch-credit" href="https://www.twitch.tv" target="_blank" rel="noopener noreferrer">Twitch</a></span> {data && <>· scraped {data.meta.scrapedAt.slice(0, 10)}</>}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1"><a href="https://x.com/danirukun" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-ink"><XLogo size={12} weight={W} />Built by danirukun</a><a href="https://ko-fi.com/danirukun" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:text-ink"><Coffee size={12} weight={W} />Support on Ko-fi</a></div></footer>
  </div>
}
