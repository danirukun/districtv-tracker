// One-off / manual backfill of D1 `streams` from Holodex /api/v2/videos (same rules as worker reconcileStreams).
// HOLODEX_API_KEY from env (never printed). Writes dist-db/streams-backfill.sql (+ .js for the connector `execute`).
import fs from 'node:fs'; import { DB } from './db-sync.mjs'
const EV_START = '2026-11-03T23:00:00Z', EV_END = '2026-11-15T08:00:00Z', FETCH_FROM = '2026-11-03T11:00:00Z' /* Holodex 'from' filters on scheduled time; early starters go live before 23:00 */, K = process.env.HOLODEX_API_KEY
if (!K) { console.error('HOLODEX_API_KEY not set'); process.exit(1) }
const ch = JSON.parse(fs.readFileSync('scripts/data/youtube-channels.json', 'utf8')).channels
const DV_RE = /district\s*v|ディストリクト\s*v|#dv2\b/i, dvText = x => DV_RE.test(String(x ?? '').normalize('NFKC')) // keep in sync with worker/streams.js MATCHERS.YouTube
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`
const now = new Date().toISOString(), out = [fs.readFileSync('migrations/0003_streams.sql', 'utf8').replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim()]
let n = 0, miss = []
for (const [pid, c] of Object.entries(ch)) {
  const r = await fetch(`https://holodex.net/api/v2/videos?channel_id=${c.channelId}&type=stream&from=${FETCH_FROM}&to=${EV_END}&limit=50&include=live_info,description`, { headers: { 'X-APIKEY': K } })
  if (!r.ok) { miss.push(pid + ':' + r.status); continue }
  const vs = await r.json(); if (!vs.length) miss.push(pid + ':none')
  for (const v of vs) {
    const start = v.start_actual, end = v.status === 'past' ? v.end_actual ?? null : null
    if (!start || (v.status !== 'past' && v.status !== 'live') || start >= EV_END || (end && end < EV_START)) continue
    const by = dvText(v.title) ? 'title' : dvText(v.description) ? 'description' : 'none'
    const dur = end ? (v.duration || Math.round((Date.parse(end) - Date.parse(start)) / 1000)) : null, st = end ? 'ended' : 'live'
    out.push(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by) VALUES (${[q(v.id), q(pid), q('YouTube'), q(v.title), q('https://www.youtube.com/watch?v=' + v.id), q(start), q(end), q(dur), 'NULL', q(st), q('backfill'), q(now), by === 'none' ? 0 : 1, q(by)].join(',')}) ON CONFLICT(video_id) DO UPDATE SET participant_id=excluded.participant_id,title=excluded.title,start_at=excluded.start_at,end_at=CASE WHEN excluded.status='ended' THEN excluded.end_at ELSE streams.end_at END,duration_s=CASE WHEN excluded.status='ended' THEN excluded.duration_s ELSE streams.duration_s END,status=CASE WHEN excluded.status='ended' THEN 'ended' ELSE streams.status END,updated_at=excluded.updated_at,is_districtv=excluded.is_districtv,dv_matched_by=excluded.dv_matched_by;`)
    n++
  }
  await new Promise(r => setTimeout(r, 150))
}
fs.mkdirSync('dist-db', { recursive: true }); fs.writeFileSync('dist-db/streams-backfill.sql', out.join('\n') + '\n')
fs.writeFileSync('dist-db/streams-backfill.js', `async () => { const r = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/d1/database/${DB}/query\`, body: { sql: ${JSON.stringify(out.join('\n'))} } }); const c = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/d1/database/${DB}/query\`, body: { sql: "SELECT count(*) n, sum(status='live') live, count(DISTINCT participant_id) people, sum(is_districtv=1) dv, sum(dv_matched_by='description') by_desc, sum(dv_matched_by IS NULL) unchecked FROM streams" } }); return { ok: r.success, counts: c.result[0].results[0] } }`)
console.log(`backfill: ${n} streams from ${Object.keys(ch).length} channels; no streams/failed: ${miss.length}`); console.log(miss.join(' '))
