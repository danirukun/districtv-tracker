// Writes dist-worker/deploy.js: code for the Cloudflare connector's `execute` tool that uploads dist-worker/worker.js
// as districtv-tracker (keeping secrets such as HOLODEX_API_KEY and the optional YOUTUBE_API_KEY) and sets the */5 cron for live polling and the */20 6,18 stream-history reconcile, with bindings AV (KV districtv-avatars) and DB (D1 districtv).
import fs from 'node:fs'; import { DB } from './db-sync.mjs'
import { assertEventLogBundle } from './assert-event-log-bundle.mjs'
const w = fs.readFileSync('dist-worker/worker.js', 'utf8')
assertEventLogBundle(w)
const meta = { main_module: 'worker.js', compatibility_date: '2026-10-01', keep_bindings: ['secret_text'], bindings: [{ type: 'kv_namespace', name: 'AV', namespace_id: '2a0ed014a88f4d3098b5c1755a0c4b72' }, { type: 'd1', name: 'DB', id: DB }] }
fs.writeFileSync('dist-worker/deploy.js', `async () => { const f = new FormData(); f.append('metadata', new Blob([${JSON.stringify(JSON.stringify(meta))}], { type: 'application/json' })); f.append('worker.js', new Blob([${JSON.stringify(w)}], { type: 'application/javascript+module' }), 'worker.js'); const r = await cloudflare.request({ method: 'PUT', path: \`/accounts/\${accountId}/workers/scripts/districtv-tracker\`, body: f }); const s = await cloudflare.request({ method: 'PUT', path: \`/accounts/\${accountId}/workers/scripts/districtv-tracker/schedules\`, body: [{ cron: '*/5 * * * *' }, { cron: '*/20 6,18 * * *' }] }); return { ok: r.success, bindings: r.result.bindings?.map(b => b.name + ':' + b.type), crons: s.result?.schedules?.map(x => x.cron) } }`)
console.log('wrote dist-worker/deploy.js')
