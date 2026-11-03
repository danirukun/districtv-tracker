import { createRoot } from 'react-dom/client'; import { useEffect, useState } from 'react'; import './index.css'; import App, { type D } from './App'; import { WidgetClock, WidgetConfig } from './Widget'
function Root() {
  const [data, setData] = useState<D | null>(null)
  useEffect(() => { const load = (n = 0): Promise<void> => fetch('/api/participants').then(r => r.ok ? r.json() : Promise.reject(r.status)).then(setData).catch(() => n < 3 ? new Promise(res => setTimeout(res, 1000 * 2 ** n)).then(() => load(n + 1)) : undefined); load() }, [])
  return <App data={data} />
}
const path = location.pathname.replace(/\/$/, '')
createRoot(document.getElementById('root')!).render(path.startsWith('/widget/clock') ? <WidgetClock /> : path === '/widget' ? <WidgetConfig /> : <Root />)
