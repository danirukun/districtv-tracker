import { useEffect, useState } from 'react'
import { ArrowSquareOut, BookOpen, CalendarBlank, CircleNotch, Clock, GlobeHemisphereWest, IdentificationBadge, Medal, Scroll, XLogo } from '@phosphor-icons/react'
import { SiteNav } from './App'

type Kind = 'promotion' | 'role_change' | 'event' | 'rp'
type Source = { url: string; postedAt: string; author: string }
type Subject = { vtuber: string; character: string | null; participantId: string | null }
type Entry = {
  id: string
  kind: Kind
  summary: string
  subjects: Subject[]
  sources: Source[]
  postedAt: string
  eventAtPrecision: 'post'
  model: string
  note: string
}
type Status = { lastAttemptAt: string | null; lastStatus: 'none' | 'ok' | 'failed'; lastError: string | null; lastSuccessAt: string | null }
type Payload = {
  ok: true
  disclaimer: string
  attribution: string
  timezone: 'UTC'
  degraded?: boolean
  statusUnavailable?: boolean
  lastSuccessAt: string | null
  status: Status
  page: { limit: number; nextCursor: string | null; total: number }
  entries: Entry[]
}
type Ready = { kind: 'ready'; data: Payload; entries: Entry[]; nextCursor: string | null; loadingMore: boolean; moreError: boolean }
type Phase = { kind: 'loading' } | { kind: 'error' } | Ready

const LIMIT = 20
const KIND: Record<Kind, string> = { promotion: 'Promotion', role_change: 'Role change', event: 'Event', rp: 'RP development' }
const tzName = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const tzLabel = () => {
  const o = -new Date().getTimezoneOffset(), h = Math.trunc(o / 60), m = Math.abs(o % 60)
  return 'UTC' + (o >= 0 ? '+' : '-') + Math.abs(h) + (m ? ':' + String(m).padStart(2, '0') : '')
}
const utcDay = (iso: string) => iso.slice(0, 10)
const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d))) + ' UTC'
}
const utcClock = (iso: string) => iso.slice(11, 16) + ' UTC'
const localClock = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) + ' ' + tzName() + ' (' + tzLabel() + ')'
const when = (iso: string | null) => iso ? utcClock(iso) + ' / ' + localClock(iso) : ''
const isPayload = (j: unknown): j is Payload => {
  const o = j as Payload
  return !!o && o.ok === true && Array.isArray(o.entries) && !!o.status && !!o.page && typeof o.disclaimer === 'string'
}
const subjectLine = (s: Subject) => s.character && s.character.toLowerCase() !== s.vtuber.toLowerCase() ? `${s.vtuber} as ${s.character}` : s.vtuber
const groupsOf = (entries: Entry[]) => {
  const days: { day: string; entries: Entry[] }[] = []
  for (const e of entries) {
    const day = utcDay(e.postedAt)
    const last = days[days.length - 1]
    if (!last || last.day !== day) days.push({ day, entries: [e] })
    else last.entries.push(e)
  }
  return days
}
function KindIcon({ kind }: { kind: Kind }) {
  const p = { size: 16, weight: 'bold' as const }
  if (kind === 'promotion') return <Medal {...p} />
  if (kind === 'role_change') return <IdentificationBadge {...p} />
  if (kind === 'event') return <CalendarBlank {...p} />
  return <BookOpen {...p} />
}
function CheckStatus({ data }: { data: Payload }) {
  const failed = data.status.lastStatus === 'failed' && (!data.lastSuccessAt || (!!data.status.lastAttemptAt && Date.parse(data.status.lastAttemptAt) > Date.parse(data.lastSuccessAt)))
  return <div data-testid="event-status" className="mt-4 space-y-2 text-sm">
    {data.degraded && <p role="status" className="bg-white outline-card px-3 py-2">The stored event log could not be read. The verified public entry is shown. Do not treat this page as the full log.</p>}
    {data.statusUnavailable && <p role="status" className="bg-white outline-card px-3 py-2">{data.lastSuccessAt ? 'Check status could not be loaded. The time below is the last successful check stored with the entries.' : 'Check status could not be loaded. No successful check time is stored.'}</p>}
    {failed && <p role="status" data-testid="event-failed" className="bg-white outline-card px-3 py-2">Latest check failed at {when(data.status.lastAttemptAt)}. {data.status.lastError ? data.status.lastError + '. ' : ''}The event log was not updated. {data.lastSuccessAt ? `Entries below are from the last successful check at ${when(data.lastSuccessAt)}.` : 'No successful check is stored.'}</p>}
    {!failed && data.lastSuccessAt && <p className="inline-flex items-start gap-1.5 text-ink/70"><Clock size={16} weight="bold" className="text-tower shrink-0 mt-0.5" />Last successful check: {when(data.lastSuccessAt)}.</p>}
    {!failed && !data.lastSuccessAt && <p className="inline-flex items-start gap-1.5 text-ink/70"><Clock size={16} weight="bold" className="text-tower shrink-0 mt-0.5" />No successful check is stored yet.</p>}
  </div>
}
function EntryCard({ e }: { e: Entry }) {
  return <article data-testid="event-entry" data-kind={e.kind} aria-label={e.summary} className="passport relative overflow-hidden text-white p-3 sm:p-4 min-w-0">
    <div className="flex items-start justify-between gap-3">
      <span className="pp-logo">DISTRICT<span className="text-white">V</span></span>
      <span className="pp-label inline-flex items-center gap-1 text-right"><KindIcon kind={e.kind} />{KIND[e.kind] ?? e.kind}</span>
    </div>
    <h3 className="mt-2 font-display font-bold text-lg leading-snug text-[#C9D6FF] break-words">{e.summary}</h3>
    <p className="mt-1 text-sm text-white/85 break-words">{e.subjects.map(subjectLine).join(', ')}</p>
    <p className="mt-2 text-xs text-white/80">AI summary by {e.model}. Roleplay, not a real-world report.</p>
    <dl className="mt-3 space-y-1 text-sm">
      <div className="flex flex-wrap gap-x-2 gap-y-0.5"><dt className="pp-label">Post time</dt><dd className="font-display font-bold tabular-nums">{utcClock(e.postedAt)}</dd></div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5"><dt className="pp-label">Local time</dt><dd className="tabular-nums text-white/85">{localClock(e.postedAt)}</dd></div>
    </dl>
    <p className="mt-2 text-xs text-white/80 break-words">{e.note || 'The time above is the source post time. A separate event time is not known.'}</p>
    <div className="mt-3 flex flex-wrap gap-2">
      {e.sources.map(s => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 px-2 py-2 bg-white/10 hover:bg-white/20 font-semibold text-sm focus-visible:ring-2 ring-cyan"><XLogo size={14} weight="bold" />Source post by @{s.author}<ArrowSquareOut size={14} weight="bold" /></a>)}
    </div>
  </article>
}

export default function EventLog() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  useEffect(() => { document.title = 'Event log | District V Season 2' }, [])
  useEffect(() => {
    let dead = false
    const load = () => fetch('/api/events?limit=' + LIMIT, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => {
      if (dead) return
      if (!isPayload(j)) { setPhase({ kind: 'error' }); return }
      setPhase({ kind: 'ready', data: j, entries: j.entries, nextCursor: j.page.nextCursor, loadingMore: false, moreError: false })
    }).catch(() => { if (!dead) setPhase({ kind: 'error' }) })
    load()
    return () => { dead = true }
  }, [])
  const more = () => {
    if (phase.kind !== 'ready' || !phase.nextCursor || phase.loadingMore) return
    const cursor = phase.nextCursor
    setPhase({ ...phase, loadingMore: true, moreError: false })
    fetch('/api/events?limit=' + LIMIT + '&cursor=' + encodeURIComponent(cursor), { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => {
      if (!isPayload(j)) throw new Error('load')
      setPhase(p => {
        if (p.kind !== 'ready') return p
        const ids = new Set(p.entries.map(e => e.id))
        return { ...p, entries: [...p.entries, ...j.entries.filter(e => !ids.has(e.id))], nextCursor: j.page.nextCursor, loadingMore: false, moreError: false }
      })
    }).catch(() => setPhase(p => p.kind === 'ready' ? { ...p, loadingMore: false, moreError: true } : p))
  }
  const days = phase.kind === 'ready' ? groupsOf(phase.entries) : []
  return <div className="min-h-screen">
    <header className="paper text-ink"><SiteNav sub="Event log" /></header>
    <main className="max-w-3xl mx-auto px-4 pt-5 pb-12">
      <h1 className="font-display italic font-bold text-tower text-2xl md:text-3xl uppercase">Event log</h1>
      <p className="mt-2 text-sm text-ink/70 inline-flex items-start gap-1.5"><GlobeHemisphereWest size={16} weight="bold" className="text-tower shrink-0 mt-0.5" />Days are grouped in UTC. Each post also shows {tzName()} ({tzLabel()}).</p>
      {phase.kind === 'loading' && <div role="status" aria-label="Loading" data-testid="event-loading" className="mt-10 grid place-items-center text-tower"><CircleNotch size={28} weight="bold" className="animate-spin" /></div>}
      {phase.kind === 'error' && <div role="alert" data-testid="event-error" className="mt-6 bg-white outline-card p-4 text-sm">
        <p>The event log could not be loaded. This is not a successful check.</p>
        <button type="button" onClick={() => { setPhase({ kind: 'loading' }); location.reload() }} className="mt-3 min-h-11 px-3 bg-cyan text-ink font-display font-bold outline-chip focus-visible:ring-2 ring-cyan">Try again</button>
      </div>}
      {phase.kind === 'ready' && <>
        <section data-testid="event-disclaimer" className="mt-4 bg-white outline-card p-4 text-sm leading-relaxed">
          <h2 className="inline-flex items-center gap-1.5"><Scroll size={14} weight="bold" />About these cards</h2>
          <p className="mt-2 text-ink/80">{phase.data.disclaimer}</p>
          <p className="mt-2 text-ink/70">{phase.data.attribution}</p>
        </section>
        <CheckStatus data={phase.data} />
        {phase.entries.length === 0 && <div data-testid="event-empty" className="mt-8 text-center text-sm text-ink/70">
          <Scroll size={28} weight="bold" className="mx-auto text-tower" />
          <p className="mt-2">No event log entries are stored.</p>
        </div>}
        <div className="mt-6 space-y-6">
          {days.map(g => <section key={g.day} aria-labelledby={'day-' + g.day}>
            <h2 id={'day-' + g.day} data-testid="event-day" className="event-day">{dayLabel(g.day)}</h2>
            <div className="mt-2 space-y-3">{g.entries.map(e => <EntryCard key={e.id} e={e} />)}</div>
          </section>)}
        </div>
        {phase.moreError && <p role="alert" data-testid="event-more-error" className="mt-4 text-sm">More entries could not be loaded. Entries already shown are unchanged.</p>}
        {phase.nextCursor && <button type="button" data-testid="event-more" onClick={more} disabled={phase.loadingMore} className="mt-4 min-h-11 px-3 bg-cyan text-ink font-display font-bold outline-chip focus-visible:ring-2 ring-cyan disabled:opacity-50">{phase.loadingMore ? 'Loading' : 'Load more'}</button>}
      </>}
    </main>
  </div>
}
