// One-off / manual backfill of D1 `streams` from Holodex /api/v2/videos (same rules as worker reconcileStreams).
// A channel Holodex answers 404 for is read from the YouTube Data API when YOUTUBE_API_KEY is set (never printed).
// Without that key the channel is listed and no times are invented. Writes dist-db/streams-backfill.sql (+ .js for the connector `execute`).
import fs from 'node:fs'; import { DB } from './db-sync.mjs'
import { ytRowsFromApi } from '../worker/streams.js'
const EV_START = '2026-11-03T23:00:00Z', EV_END = '2026-11-15T08:00:00Z', FETCH_FROM = '2026-11-03T11:00:00Z' /* Holodex 'from' filters on scheduled time; early starters go live before 23:00 */, K = process.env.HOLODEX_API_KEY, YT = process.env.YOUTUBE_API_KEY
if (!K) { console.error('HOLODEX_API_KEY not set'); process.exit(1) }
const HIST_BEFORE = new Date(Date.parse(EV_START) - 48 * 3600 * 1000).toISOString()
async function ytJson(url) {
  const r = await fetch(url, { headers: { 'X-goog-api-key': YT, accept: 'application/json' } })
  if (!r.ok) { try { await r.body?.cancel?.() } catch { /* ignore */ }; const err = new Error('youtube ' + r.status); err.status = r.status; throw err }
  return r.json()
}
const ch = JSON.parse(fs.readFileSync('scripts/data/youtube-channels.json', 'utf8')).channels
const DV_RE = /district\s*v|ディストリクト\s*v|#dv2\b/i, dvText = x => DV_RE.test(String(x ?? '').normalize('NFKC')) // keep in sync with worker/streams.js MATCHERS.YouTube
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`
const now = new Date().toISOString(), out = [fs.readFileSync('migrations/0003_streams.sql', 'utf8').replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim()]
let n = 0, miss = [], absent = []
const emit = (row, st, dur) => { out.push(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by) VALUES (${[q(row.id), q(row.pid), q('YouTube'), q(row.title), q(row.url), q(row.start), q(row.end), q(dur), 'NULL', q(st), q('backfill'), q(now), row.by === 'none' ? 0 : 1, q(row.by)].join(',')}) ON CONFLICT(video_id) DO UPDATE SET participant_id=excluded.participant_id,title=excluded.title,start_at=excluded.start_at,end_at=CASE WHEN excluded.status='ended' THEN excluded.end_at ELSE streams.end_at END,duration_s=CASE WHEN excluded.status='ended' THEN excluded.duration_s ELSE streams.duration_s END,status=CASE WHEN excluded.status='ended' THEN 'ended' ELSE streams.status END,updated_at=excluded.updated_at,is_districtv=excluded.is_districtv,dv_matched_by=excluded.dv_matched_by;`); n++ }
for (const [pid, c] of Object.entries(ch)) {
  const r = await fetch(`https://holodex.net/api/v2/videos?channel_id=${c.channelId}&type=stream&from=${FETCH_FROM}&to=${EV_END}&limit=50&include=live_info,description`, { headers: { 'X-APIKEY': K } })
  if (!r.ok) { try { await r.body?.cancel?.() } catch { /* ignore */ } }
  const vs = r.ok ? await r.json() : []
  if (r.ok && Array.isArray(vs) && vs.length) {
  for (const v of vs) {
    const start = v.start_actual, end = v.status === 'past' ? v.end_actual ?? null : null
    if (!start || (v.status !== 'past' && v.status !== 'live') || start >= EV_END || (end && end < EV_START)) continue
    const by = dvText(v.title) ? 'title' : dvText(v.description) ? 'description' : 'none'
    const dur = end ? (v.duration || Math.round((Date.parse(end) - Date.parse(start)) / 1000)) : null, st = end ? 'ended' : 'live'
    emit({ id: v.id, pid, title: v.title, url: 'https://www.youtube.com/watch?v=' + v.id, start, end, by }, st, dur)
  }
    await new Promise(r => setTimeout(r, 150)); continue
  }
  const cr = await fetch('https://holodex.net/api/v2/channels/' + encodeURIComponent(c.channelId), { headers: { 'X-APIKEY': K } })
  try { await cr.body?.cancel?.() } catch { /* ignore */ }
  if (cr.status === 404) absent.push([pid, c])
  else miss.push(pid + (cr.ok ? ':none' : ':' + (r.ok ? cr.status : r.status)))
  await new Promise(r => setTimeout(r, 150))
}
if (absent.length && !YT) console.log('needs YOUTUBE_API_KEY for Holodex-absent channels: ' + absent.map(([pid]) => pid).join(' '))
for (const [pid, c] of (YT ? absent : [])) {
  try {
    const chj = await ytJson('https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=' + encodeURIComponent(c.channelId) + '&maxResults=1')
    const playlistId = chj.items?.[0]?.contentDetails?.relatedPlaylists?.uploads
    if (!playlistId) { miss.push(pid + ':yt-no-uploads'); continue }
    const items = []; let token = ''
    for (let p = 0; p < 2; p++) {
      const page = await ytJson('https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=50&playlistId=' + encodeURIComponent(playlistId) + (token ? '&pageToken=' + encodeURIComponent(token) : ''))
      items.push(...(page.items ?? [])); token = page.nextPageToken || ''
      if (!token) break
      const oldest = items.reduce((m, it) => { const ts = it.contentDetails?.videoPublishedAt || it.snippet?.publishedAt || ''; return ts && (!m || ts < m) ? ts : m }, '')
      if (oldest && oldest < HIST_BEFORE) break
    }
    const ids = [...new Set(items.filter(it => dvText(it.snippet?.title) || dvText(it.snippet?.description)).map(it => it.contentDetails?.videoId || it.snippet?.resourceId?.videoId).filter(Boolean))].slice(0, 50)
    const vids = ids.length ? (await ytJson('https://www.googleapis.com/youtube/v3/videos?part=snippet,liveStreamingDetails&maxResults=50&id=' + ids.map(encodeURIComponent).join(','))).items ?? [] : []
    for (const row of ytRowsFromApi(vids, pid)) {
      if (row.status === 'open') continue
      emit(row, row.status === 'ended' ? 'ended' : 'live', row.status === 'ended' ? row.dur : null)
    }
  } catch (e) { miss.push(pid + ':yt-' + (e.status ?? 'fail')) }
  await new Promise(r => setTimeout(r, 150))
}
fs.mkdirSync('dist-db', { recursive: true }); fs.writeFileSync('dist-db/streams-backfill.sql', out.join('\n') + '\n')
fs.writeFileSync('dist-db/streams-backfill.js', `async () => { const r = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/d1/database/${DB}/query\`, body: { sql: ${JSON.stringify(out.join('\n'))} } }); const c = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/d1/database/${DB}/query\`, body: { sql: "SELECT count(*) n, sum(status='live') live, count(DISTINCT participant_id) people, sum(is_districtv=1) dv, sum(dv_matched_by='description') by_desc, sum(dv_matched_by IS NULL) unchecked FROM streams" } }); return { ok: r.success, counts: c.result[0].results[0] } }`)
console.log(`backfill: ${n} streams from ${Object.keys(ch).length} channels; no streams/failed: ${miss.length}`); console.log(miss.join(' '))
