// Writes dist-worker/deploy.js: code for the Cloudflare connector's `execute` tool that uploads dist-worker/worker.js
// as districtv-tracker with bindings AV (KV districtv-avatars) and DB (D1 districtv).
import fs from 'node:fs'; import { DB } from './db-sync.mjs'
const w = fs.readFileSync('dist-worker/worker.js', 'utf8')
const meta = { main_module: 'worker.js', compatibility_date: '2026-10-01', bindings: [{ type: 'kv_namespace', name: 'AV', namespace_id: '2a0ed014a88f4d3098b5c1755a0c4b72' }, { type: 'd1', name: 'DB', id: DB }] }
fs.writeFileSync('dist-worker/deploy.js', `async () => { const f = new FormData(); f.append('metadata', new Blob([${JSON.stringify(JSON.stringify(meta))}], { type: 'application/json' })); f.append('worker.js', new Blob([${JSON.stringify(w)}], { type: 'application/javascript+module' }), 'worker.js'); const r = await cloudflare.request({ method: 'PUT', path: \`/accounts/\${accountId}/workers/scripts/districtv-tracker\`, body: f }); return { ok: r.success, bindings: r.result.bindings?.map(b => b.name + ':' + b.type) } }`)
console.log('wrote dist-worker/deploy.js')
