import { defineConfig } from 'vite'; import react from '@vitejs/plugin-react'; import tailwindcss from '@tailwindcss/vite'; import fs from 'node:fs'
// Dev/preview only: serve /api/participants from the local export (production reads D1 in the Worker)
const api = { name: 'local-api', configureServer(s: any) { s.middlewares.use('/api/participants', (_: any, res: any) => { res.setHeader('content-type', 'application/json'); res.end(fs.readFileSync('src/data/districtv.json')) }); s.middlewares.use('/api/live', (_: any, res: any) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ updatedAt: null, stale: true, people: {} })) }) } }
export default defineConfig({ plugins: [react(), tailwindcss(), { ...api, configurePreviewServer: api.configureServer }] })
