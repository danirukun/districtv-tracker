import { useMemo, useState } from 'react'
import data from './data/districtv.json'
type P = (typeof data.participants)[number]
const START = new Date('2026-11-03T00:00:00Z'), END = new Date('2026-11-15T23:59:59Z')
const NONE = 'Unaffiliated / unknown'
const grp = (p: P) => p.group ?? NONE
const handle = (p: P) => p.x?.split('/').pop()
const plat = { Twitch: 'bg-[#9146FF]', YouTube: 'bg-[#FF0033]', Other: 'bg-tower', Unknown: 'bg-ink/10' } as Record<string, string>
const watchUrl = (p: P) => p.stream.url ?? (p.stream.platform === 'YouTube' && p.stream.label ? `https://www.youtube.com/results?search_query=${encodeURIComponent(p.stream.label)}` : null)

function Spark({ className = '' }) { return <svg viewBox="0 0 20 20" className={className} aria-hidden><path d="M10 0 12 8 20 10 12 12 10 20 8 12 0 10 8 8Z" fill="currentColor" /></svg> }

function Avatar({ p, size = 56 }: { p: P; size?: number }) {
  const [bad, setBad] = useState(false)
  const init = p.vtuber.replace(/[^A-Za-z ]/g, '').split(' ').map(w => w[0]).join('').slice(0, 2) || '?'
  return bad || !p.avatar
    ? <div style={{ width: size, height: size }} className="grid place-items-center bg-tower font-display font-bold text-tower shrink-0" title="No avatar available">{init}</div>
    : <img src={p.avatar} alt="" width={size} height={size} loading="lazy" onError={() => setBad(true)} className="object-cover shrink-0 bg-tower" style={{ width: size, height: size }} />
}

function Card({ p }: { p: P }) {
  const w = watchUrl(p)
  return <article className="relative bg-white p-3 flex gap-3 outline-card min-w-0">
    <Avatar p={p} />
    <div className="min-w-0 flex-1">
      <div className="font-display font-bold italic text-tower text-[15px] leading-tight truncate">{p.character ?? <span className="text-ink/45 not-italic font-medium">Character TBA</span>}</div>
      <div className="text-sm truncate">{p.vtuber}</div>
      <div className="mt-1.5 flex flex-wrap gap-1 text-[11px] font-display font-medium uppercase tracking-wide">
        <span className="px-1.5 py-0.5 bg-ink/10">{grp(p)}</span>
        {p.role && <span className="px-1.5 py-0.5 bg-cyan text-ink outline-chip">{p.role}{p.callSign && ` · ${p.callSign}`}</span>}
        {p.conflicts.length > 0 && <span className="px-1.5 py-0.5 bg-amber-400 text-ink" title={p.conflicts.join('\n')}>Sources differ</span>}
      </div>
      <div className="mt-2 flex gap-1.5 text-xs whitespace-nowrap">
        {w ? <a href={w} target="_blank" rel="noreferrer" className={`${plat[p.stream.platform]} px-2 py-1 font-semibold text-white`} title={p.stream.linkSource}>{p.stream.platform} ↗</a>
          : <span className="px-2 py-1 bg-ink/10 text-ink/55">Stream unknown</span>}
        {p.x && <a href={p.x} target="_blank" rel="noreferrer" className="px-2 py-1 bg-ink text-paper font-semibold">@{handle(p)}</a>}
      </div>
    </div>
  </article>
}

export default function App() {
  const ps = data.participants as P[]
  const [q, setQ] = useState(''), [g, setG] = useState('All'), [pf, setPf] = useState('All'), [roleOnly, setRoleOnly] = useState(false)
  const groups = useMemo(() => Object.entries(ps.reduce((a, p) => (a[grp(p)] = (a[grp(p)] ?? 0) + 1, a), {} as Record<string, number>)).sort((a, b) => a[0] === NONE ? 1 : b[0] === NONE ? -1 : b[1] - a[1]), [ps])
  const plats = useMemo(() => Object.entries(ps.reduce((a, p) => (a[p.stream.platform] = (a[p.stream.platform] ?? 0) + 1, a), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]), [ps])
  const roles = useMemo(() => Object.entries(ps.filter(p => p.role).reduce((a, p) => ((a[p.role!] ??= []).push(p), a), {} as Record<string, P[]>)), [ps])
  const shown = ps.filter(p => (g === 'All' || grp(p) === g) && (pf === 'All' || p.stream.platform === pf) && (!roleOnly || p.role) &&
    [p.vtuber, p.character, p.role, p.group, handle(p)].join(' ').toLowerCase().includes(q.toLowerCase()))
  const now = new Date(), days = Math.ceil((+START - +now) / 864e5)
  const status = now < START ? `T−${days} day${days === 1 ? "" : "s"}` : now <= END ? 'Event running now' : 'Event ended'
  const chip = (on: boolean) => `px-2.5 py-1 text-xs font-display font-medium whitespace-nowrap ${on ? 'bg-cyan text-ink outline-chip' : 'bg-ink/5 hover:bg-ink/10'}`

  return <div className="min-h-screen">
    <header className="paper relative text-ink">
      <div className="corner tl">Fan tracker</div><div className="corner tr">VTuber GTA RP</div><div className="corner bl">District V Season 2</div><div className="corner br">11.03.26</div>
      <div className="max-w-7xl mx-auto px-4 pt-10 pb-8 md:py-10 grid md:grid-cols-[1fr_auto] gap-5 items-center">
        <h1><img src="/logo-art.jpg" alt="District V" className="logo-crop w-full max-w-[620px] [mask-image:radial-gradient(ellipse_at_center,black_60%,transparent_75%)]" /><span className="sr-only">District V Season 2</span></h1>
        <dl className="grid grid-cols-3 bg-white outline-card text-xs md:text-sm">
          {[['Status', status], ['Dates', 'Nov 3 – 15'], ['Cast', `${ps.length}`]].map(([k, v]) => <div key={k} className="px-3 md:px-4 py-2 border-r-2 border-tower last:border-0"><dt className="label text-ink/50">{k}</dt><dd className="font-display font-bold italic text-tower whitespace-nowrap">{v}</dd></div>)}
        </dl>
      </div>
    </header>

    <main className="max-w-7xl mx-auto px-4 py-6 grid lg:grid-cols-[1fr_300px] gap-6">
      <section className="min-w-0">
        <div className="sticky top-0 z-10 bg-paper/95 py-3 space-y-2 border-b border-ink/10">
          <div className="flex gap-2 items-center">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a VTuber, character or role" className="flex-1 min-w-0 bg-white px-3 py-2 text-sm outline-none focus:ring-2 ring-cyan" />
            <span className="text-xs font-display whitespace-nowrap"><b className="text-tower">{shown.length}</b> shown</span>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {['All', ...plats.map(x => x[0])].map(x => <button key={x} onClick={() => setPf(x)} className={chip(pf === x)}>{x}</button>)}
            <span className="w-px bg-ink/20 mx-1" />
            <button onClick={() => setRoleOnly(!roleOnly)} className={chip(roleOnly)}>Has known role</button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {[['All', ps.length] as [string, number], ...groups].map(([x, n]) => <button key={x} onClick={() => setG(x)} className={chip(g === x)}>{x} <span className="opacity-60">{n}</span></button>)}
          </div>
        </div>
        <div className="mt-4 grid sm:grid-cols-2 xl:grid-cols-3 gap-3">{shown.map(p => <Card key={p.vtuber} p={p} />)}</div>
        {!shown.length && <p className="mt-8 text-center text-sm text-ink/55">No one matches those filters.</p>}
      </section>

      <aside className="space-y-5 text-sm">
        <section className="bg-white outline-card halftone p-4">
          <h2 className="font-display font-bold italic text-tower uppercase tracking-wide">Where to watch</h2>
          <table className="mt-2 w-full"><tbody>{plats.map(([k, n]) => <tr key={k} className="border-t border-ink/10">
            <td className="py-1.5"><span className={`inline-block w-2.5 h-2.5 mr-2 ${plat[k]}`} />{k}</td>
            <td className="text-right font-bold font-display">{n}</td>
            <td className="w-24 pl-2"><div className="h-1.5 bg-cyan" style={{ width: `${n / ps.length * 100}%` }} /></td></tr>)}</tbody></table>
          <p className="mt-2 text-[11px] text-ink/55"><b>Live status</b> isn't connected yet; links open each channel.</p>
        </section>

        <section className="bg-white outline-card p-4">
          <h2 className="font-display font-bold italic text-tower uppercase tracking-wide">Factions & jobs</h2>
          <ul className="mt-2 space-y-2">{roles.map(([r, list]) => <li key={r}>
            <div className="font-display font-bold text-xs uppercase text-cyan">{r} <span className="text-ink/45">{list.length}</span></div>
            <div className="flex flex-wrap gap-1 mt-1">{list.map(p => <span key={p.vtuber} className="px-1.5 py-0.5 bg-ink/5 text-xs">{p.character ?? p.vtuber}</span>)}</div></li>)}</ul>
          <p className="mt-2 text-[11px] text-ink/55">Only <b>{ps.filter(p => p.role).length}</b> roles announced so far. Relationships aren't published yet.</p>
        </section>

        <section className="bg-white outline-card p-4">
          <h2 className="font-display font-bold italic text-tower uppercase tracking-wide">Event</h2>
          <table className="mt-2 w-full text-xs"><tbody>{[
            ['Game', 'GTA V roleplay'], ['Dates', 'From 11.03.26 · ends ~Nov 15*'], ['Daily hours', 'Unknown'], ['Server', 'Unknown'], ['Official account', 'Not found'], ['Hashtag', '#DistrictV2'],
          ].map(([k, v]) => <tr key={k} className="border-t border-ink/10"><th className="py-1.5 text-left font-semibold text-ink/60 pr-2">{k}</th><td className={v.match(/Unknown|Not found/) ? 'text-ink/45' : 'font-semibold'}>{v}</td></tr>)}</tbody></table>
          <a href="https://youtu.be/_bFsxdBlHLs" target="_blank" rel="noreferrer" className="mt-3 block relative group">
            <img src="/keyart.jpg" alt="District V cinematic trailer" className="w-full sticker" />
            <span className="absolute bottom-2 left-2 bg-night px-2 py-1 text-xs font-display font-bold">Watch trailer ↗</span></a>
          <p className="mt-2 text-[11px] text-ink/55">Start 11.03.26 is printed on the official logo art. *End date from participants' posts.</p>
        </section>
      </aside>
    </main>
    <footer className="max-w-7xl mx-auto px-4 pb-8 text-[11px] text-ink/45">Fan tracker. Data: <a className="underline" href="https://nijien.miraheze.org/wiki/District_V/Characters/Season_2">NijiEN wiki</a> · <a className="underline" href="https://docs.google.com/spreadsheets/d/1Rm9lV5bYBLBk70mRUaKgA9apNxHdJlEOc_6tvAVwgOs/htmlview">community sheet</a> · scraped {data.meta.scrapedAt.slice(0, 10)}</footer>
  </div>
}
