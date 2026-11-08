import { createRoot } from 'react-dom/client'; import { useEffect, useState } from 'react'; import './index.css'; import App, { type D, type Live } from './App'; import { WidgetClock, WidgetConfig } from './Widget'; import Timeline from './Timeline'; import Privacy from './Privacy'; import EventLog from './EventLog'; import { siteName } from './site'
function Root() {
  const [data, setData] = useState<D | null>(null)
  useEffect(() => { document.title = siteName }, [])
  useEffect(() => { const load = (n = 0): Promise<void> => fetch('/api/participants').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(setData).catch(() => n < 3 ? new Promise(res => setTimeout(res, 1000 * 2 ** n)).then(() => load(n + 1)) : undefined); load() }, [])
  // Live status (/api/live, Holodex): polled once a minute; any failure or stale snapshot means nobody shown live.
  const [live, setLive] = useState<Live>({}), [liveReady, setLiveReady] = useState(false)
  useEffect(() => { let t = 0; const poll = () => fetch('/api/live', { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(r.status)).then(j => setLive(!j || j.stale || typeof j.people !== 'object' || !j.people ? {} : Object.fromEntries(Object.entries(j.people as Live).filter(([, v]) => v?.status === 'live' && typeof v.url === 'string' && /^https:\/\//.test(v.url))))).catch(() => setLive({})).finally(() => { setLiveReady(true); t = window.setTimeout(poll, 60_000) }); poll(); return () => clearTimeout(t) }, [])
  return <App data={data} live={live} liveReady={liveReady} />
}
const path = location.pathname.replace(/\/$/, '')
createRoot(document.getElementById('root')!).render(path.startsWith('/widget/clock') ? <WidgetClock /> : path === '/widget' ? <WidgetConfig /> : path === '/timeline' ? <Timeline /> : path === '/events' ? <EventLog /> : path === '/privacy' ? <Privacy /> : <Root />)
