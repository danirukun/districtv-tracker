// Stream history (D1 `streams`, migrations/0003_streams.sql).
// - recordStreams: called by the */5 live poll with the live YouTube videos it saw; upserts them and marks
//   streams that dropped off the live list as ended (only when the YouTube provider succeeded).
// - reconcileStreams: twice a day (cron "*/20 6,18 * * *", 30 channels per run via a KV cursor) asks Holodex
//   /api/v2/videos per channel for streams since the event start and writes exact start_actual/end_actual.
// - streamsApi: GET /api/streams?from=&to= (ISO), streams overlapping the window, joined to participants.
const EV_START = '2026-11-03T23:00:00Z', EV_END = '2026-11-15T08:00:00Z', FETCH_FROM = '2026-11-03T11:00:00Z' /* Holodex 'from' filters on scheduled time; early starters go live before 23:00 */, RECON_N = 30
const HDX = env => ({ 'X-APIKEY': env.HOLODEX_API_KEY, 'user-agent': 'districtv-tracker (danirukun.com)' })
const durS = (a, b) => a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)) : null
async function recordStreams(env, seen, providerOk) {
  const now = new Date().toISOString(), st = []
  for (const v of seen) st.push(env.DB.prepare(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at)
    VALUES (?1,?2,?3,?4,?5,?6,NULL,NULL,?7,'live','poll',?8)
    ON CONFLICT(video_id) DO UPDATE SET title=excluded.title,start_at=COALESCE(streams.start_at,excluded.start_at),end_at=NULL,duration_s=NULL,
      peak_viewers=MAX(COALESCE(streams.peak_viewers,0),COALESCE(excluded.peak_viewers,0)),status='live',updated_at=excluded.updated_at`)
    .bind(v.id, v.pid, v.platform, v.title ?? null, v.url, v.start ?? now, v.viewers ?? null, now))
  if (providerOk) {
    const ids = seen.filter(v => v.platform === 'YouTube').map(v => v.id)
    st.push(env.DB.prepare(`UPDATE streams SET status='ended',end_at=?1,duration_s=CAST((julianday(?1)-julianday(start_at))*86400 AS INTEGER),updated_at=?1
      WHERE status='live' AND platform='YouTube' AND video_id NOT IN (SELECT value FROM json_each(?2))`).bind(now, JSON.stringify(ids)))
  }
  if (st.length) await env.DB.batch(st)
}
function holodexRow(v, pid, source) {
  const start = v.start_actual, end = v.status === 'past' ? (v.end_actual ?? null) : null
  if (!start || (v.status !== 'past' && v.status !== 'live')) return null
  if (start >= EV_END || (end && end < EV_START)) return null
  return { id: v.id, pid, title: v.title ?? null, url: 'https://www.youtube.com/watch?v=' + v.id, start, end, dur: end ? (v.duration || durS(start, end)) : null, status: end ? 'ended' : 'live', source }
}
function upsertExact(env, r, now) {
  return env.DB.prepare(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at)
    VALUES (?1,?2,'YouTube',?3,?4,?5,?6,?7,NULL,?8,?9,?10)
    ON CONFLICT(video_id) DO UPDATE SET participant_id=excluded.participant_id,title=excluded.title,start_at=excluded.start_at,
      end_at=CASE WHEN excluded.status='ended' THEN excluded.end_at ELSE streams.end_at END,
      duration_s=CASE WHEN excluded.status='ended' THEN excluded.duration_s ELSE streams.duration_s END,
      status=CASE WHEN excluded.status='ended' THEN 'ended' ELSE streams.status END,source=excluded.source,updated_at=excluded.updated_at`)
    .bind(r.id, r.pid, r.title, r.url, r.start, r.end, r.dur, r.status, r.source, now)
}
async function reconcileStreams(env) {
  const { results } = await env.DB.prepare("SELECT participant_id, channel_id FROM channels WHERE platform='YouTube' ORDER BY participant_id").all()
  let cur = Number(await env.AV.get('streams:cursor')) || 0; if (cur >= results.length) cur = 0
  const chunk = results.slice(cur, cur + RECON_N), now = new Date().toISOString(), st = [], errs = []
  for (const c of chunk) {
    try {
      const r = await fetch(`https://holodex.net/api/v2/videos?channel_id=${c.channel_id}&type=stream&from=${FETCH_FROM}&to=${EV_END}&limit=50&include=live_info`, { headers: HDX(env) })
      if (!r.ok) { errs.push(c.participant_id + ':' + r.status); continue }
      for (const v of await r.json()) { const row = holodexRow(v, c.participant_id, 'reconcile'); if (row) st.push(upsertExact(env, row, now)) }
    } catch (e) { errs.push(c.participant_id + ':' + String(e.message ?? e)) }
  }
  if (st.length) await env.DB.batch(st)
  const next = cur + RECON_N >= results.length ? 0 : cur + RECON_N
  await env.AV.put('streams:cursor', String(next))
  await env.AV.put('streams:reconcile', JSON.stringify({ at: now, from: cur, channels: chunk.length, rows: st.length, errors: errs }))
}
const J1 = { 'content-type': 'application/json; charset=utf-8' }
async function streamsApi(r, env, ctx) {
  const u = new URL(r.url), iso = (x, d) => { const t = Date.parse(x ?? ''); return new Date(Number.isFinite(t) ? t : Date.parse(d)).toISOString() }
  const from = iso(u.searchParams.get('from'), EV_START), to = iso(u.searchParams.get('to'), EV_END)
  const c = caches.default, k = new Request(`${u.origin}/api/streams?from=${from}&to=${to}&v=1`)
  // Zone cache rules ignore s-maxage and the zone Browser Cache TTL rewrites max-age, so: age-check the edge copy
  // ourselves (2 min) and tell browsers no-store.
  let h = await c.match(k); if (h && Date.now() - Number(h.headers.get('x-cached-at')) > 120_000) h = null
  if (h) return new Response(h.body, { headers: { ...J1, 'cache-control': 'no-store' } })
  const { results } = await env.DB.prepare(`SELECT s.video_id id, s.participant_id pid, p.vtuber, p.character, p.group_name "group", p.avatar, s.platform, s.title, s.url,
      s.start_at start, s.end_at "end", s.duration_s duration, s.peak_viewers peak, s.status
    FROM streams s LEFT JOIN participants p ON p.id = s.participant_id
    WHERE s.start_at < ?2 AND COALESCE(s.end_at, ?3) > ?1 ORDER BY s.start_at`).bind(from, to, new Date().toISOString()).all()
  const json = JSON.stringify({ from, to, event: { start: EV_START, end: EV_END }, attribution: 'Stream data from Holodex (https://holodex.net)', streams: results })
  ctx.waitUntil(c.put(k, new Response(json, { headers: { ...J1, 'cache-control': 'public, s-maxage=120', 'x-cached-at': String(Date.now()) } })))
  return new Response(json, { headers: { ...J1, 'cache-control': 'no-store' } })
}
