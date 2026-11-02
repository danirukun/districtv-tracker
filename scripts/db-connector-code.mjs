// Writes dist-db/<name>.js: an async arrow fn for the Cloudflare connector's `execute` tool that runs a SQL file on D1.
import fs from 'node:fs'; import { DB } from './db-sync.mjs'
const f = process.argv[2] ?? 'dist-db/sync.sql', sql = fs.readFileSync(f, 'utf8')
const code = `async () => { const r = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/d1/database/${DB}/query\`, body: { sql: ${JSON.stringify(sql)} } }); const c = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/d1/database/${DB}/query\`, body: { sql: 'SELECT (SELECT count(*) FROM participants) AS participants, (SELECT count(*) FROM hashtags) AS hashtags' } }); return { ok: r.success, counts: c.result[0].results[0] } }`
const out = f.replace(/\.sql$/, '.js'); fs.writeFileSync(out, code); console.log('connector code:', out)
