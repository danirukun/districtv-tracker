import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import { applyRankOverrides, rankOverridesOf } from './worker/event-log-core.js'
import { eventsApi } from './worker/events-api.js'

const participantsBody = () => {
  const data = JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8'))
  return JSON.stringify({ ...data, participants: applyRankOverrides(data.participants, rankOverridesOf(null)) })
}
const send = (res: any, status: number, body: string, type = 'application/json; charset=utf-8') => {
  res.statusCode = status
  res.setHeader('content-type', type)
  res.setHeader('cache-control', 'no-store')
  res.end(body)
}
// Dev/preview only: serve local JSON. Production reads D1 and KV in the Worker.
const api = {
  name: 'local-api',
  configureServer(s: any) {
    s.middlewares.use('/api/participants', (_req: any, res: any) => { send(res, 200, participantsBody()) })
    s.middlewares.use('/api/live', (_req: any, res: any) => { send(res, 200, JSON.stringify({ updatedAt: null, stale: true, people: {} })) })
    s.middlewares.use('/api/events', (req: any, res: any) => {
      const raw = String(req.originalUrl || req.url || '/api/events')
      const path = raw.startsWith('/api/events') ? raw : '/api/events'
      eventsApi(new Request('http://127.0.0.1' + path, { method: req.method || 'GET' }), { AV: { get: async () => null } }, { waitUntil() {} })
        .then(async r => send(res, r.status, Buffer.from(await r.arrayBuffer()).toString('utf8'), r.headers.get('content-type') || 'application/json; charset=utf-8'))
        .catch(() => send(res, 503, JSON.stringify({ ok: false, error: 'unavailable' })))
    })
  },
}
export default defineConfig({ plugins: [react(), tailwindcss(), { ...api, configurePreviewServer: api.configureServer }] })
