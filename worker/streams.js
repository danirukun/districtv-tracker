// Stream history (D1 `streams`, migrations/0003_streams.sql + 0004_streams_districtv.sql).
// - recordStreams: called by the */5 live poll with the live YouTube videos it saw; upserts them, marks streams that
//   dropped off the live list as ended (only when the YouTube provider succeeded), and fetches descriptions for up to
//   DESC_PER_POLL live streams whose DistrictV match is still unknown.
// - reconcileStreams: twice a day (cron "*/20 6,18 * * *", 30 channels per run via a KV cursor) asks Holodex
//   /api/v2/videos per channel (with descriptions) for streams since the event start and writes exact start/end + DV match.
// - streamsApi: GET /api/streams?from=&to= (ISO)&dv=1, streams overlapping the window joined to participants, each with
//   is_districtv and matched_by; dv=1 returns only DistrictV streams.
const EV_START = '2026-11-03T23:00:00Z', EV_END = '2026-11-15T08:00:00Z', FETCH_FROM = '2026-11-03T11:00:00Z' /* Holodex 'from' filters on scheduled time; early starters go live before 23:00 */, RECON_N = 30, DESC_PER_POLL = 5
const HDX = env => ({ 'X-APIKEY': env.HOLODEX_API_KEY, 'user-agent': 'districtv-tracker (danirukun.com)' })
const durS = (a, b) => a && b ? Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 1000)) : null

// ---- DistrictV detection ----
// Text pattern tuned on real Day 1 titles: #DistrictV2, #DISTRICTV2, DISTRICT V2, District V, (GTAV: District V2),
// Japanese ディストリクトV/Ｖ, and the #DV2 short tag. NFKC folds full-width letters first.
const DV_RE = /district\s*v|ディストリクト\s*v|#dv2\b/i
const dvText = x => DV_RE.test(String(x ?? '').normalize('NFKC'))
const isDistrictV = dvText
// Per-platform matchers: match(meta) -> 'title' | 'description' | 'tags' | 'none', or null when the platform data
// needed to decide is not in hand yet (e.g. description not fetched). Twitch: plug in stream tags/category here.
const MATCHERS = {
  YouTube: m => dvText(m.title) ? 'title' : m.description == null ? null : dvText(m.description) ? 'description' : 'none',
  // Twitch: Helix stream tags (e.g. DistrictV, DistrictV2) arrive with every /streams poll, so it always decides.
  Twitch: m => dvText(m.title) ? 'title' : (m.tags ?? []).some(dvText) ? 'tags' : 'none',
}
const matchDV = (platform, m) => (MATCHERS[platform] ?? (x => dvText(x.title) ? 'title' : 'none'))(m)
const dvFlag = by => by == null ? null : by === 'none' ? 0 : 1

async function recordStreams(env, seen, providerOk) {
  const now = new Date().toISOString(), st = []
  for (const v of seen) { const by = matchDV(v.platform, v); st.push(env.DB.prepare(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by)
    VALUES (?1,?2,?3,?4,?5,?6,NULL,NULL,?7,'live','poll',?8,?9,?10)
    ON CONFLICT(video_id) DO UPDATE SET title=excluded.title,start_at=COALESCE(streams.start_at,excluded.start_at),end_at=NULL,duration_s=NULL,
      peak_viewers=MAX(COALESCE(streams.peak_viewers,0),COALESCE(excluded.peak_viewers,0)),status='live',updated_at=excluded.updated_at,
      dv_matched_by=CASE WHEN excluded.platform='Twitch' THEN (CASE WHEN streams.dv_matched_by IN ('title','tags') AND excluded.dv_matched_by='none' THEN streams.dv_matched_by ELSE excluded.dv_matched_by END) WHEN excluded.dv_matched_by='title' THEN 'title' WHEN streams.dv_matched_by='title' THEN NULL ELSE streams.dv_matched_by END,
      is_districtv=CASE WHEN excluded.platform='Twitch' THEN (CASE WHEN streams.dv_matched_by IN ('title','tags') THEN 1 ELSE excluded.is_districtv END) WHEN excluded.dv_matched_by='title' THEN 1 WHEN streams.dv_matched_by='title' THEN NULL ELSE streams.is_districtv END`)
    .bind(v.id, v.pid, v.platform, v.title ?? null, v.url, v.start ?? now, v.viewers ?? null, now, dvFlag(by), by)) }
  // End streams that dropped off a provider's live list, only for providers that answered this poll.
  const okMap = typeof providerOk === 'object' && providerOk ? providerOk : { YouTube: !!providerOk }
  for (const pf of ['YouTube', 'Twitch']) if (okMap[pf]) {
    const ids = seen.filter(v => v.platform === pf).map(v => v.id)
    st.push(env.DB.prepare(`UPDATE streams SET status='ended',end_at=?1,duration_s=CAST((julianday(?1)-julianday(start_at))*86400 AS INTEGER),updated_at=?1
      WHERE status='live' AND platform=?3 AND video_id NOT IN (SELECT value FROM json_each(?2))`).bind(now, JSON.stringify(ids), pf))
  }
  if (st.length) await env.DB.batch(st)
  // Description check for streams the title didn't settle (YouTube via Holodex /videos/{id}).
  const { results } = await env.DB.prepare(`SELECT video_id, title FROM streams WHERE platform='YouTube' AND dv_matched_by IS NULL ORDER BY status='live' DESC, start_at DESC LIMIT ${DESC_PER_POLL}`).all()
  const up = []
  for (const r of results) {
    try { const x = await fetch('https://holodex.net/api/v2/videos/' + r.video_id, { headers: HDX(env) }); if (!x.ok) continue
      const v = await x.json(), by = matchDV('YouTube', { title: v.title ?? r.title, description: v.description ?? '' })
      up.push(env.DB.prepare('UPDATE streams SET dv_matched_by=?2, is_districtv=?3 WHERE video_id=?1').bind(r.video_id, by, dvFlag(by))) } catch { }
  }
  if (up.length) await env.DB.batch(up)
  if (okMap.Twitch) try { await twitchVods(env) } catch { }
}
// Ended Twitch streams: swap the channel link for the VOD (Helix /videos type=archive carries stream_id). Up to 5 per poll,
// only streams that ended in the last 6 hours (VODs appear right after; older ones without a VOD keep the channel link).
async function twitchVods(env) {
  const { results } = await env.DB.prepare(`SELECT s.video_id, s.participant_id, c.channel_id login FROM streams s JOIN channels c ON c.participant_id=s.participant_id AND c.platform='Twitch'
    WHERE s.platform='Twitch' AND s.status='ended' AND s.url NOT LIKE '%/videos/%' AND s.end_at > ?1 ORDER BY s.end_at DESC LIMIT 5`).bind(new Date(Date.now() - 6 * 3600e3).toISOString()).all()
  const up = []
  for (const r of results) {
    const u = (await helix(env, 'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(r.login))).data?.[0]; if (!u) continue
    const v = ((await helix(env, `https://api.twitch.tv/helix/videos?user_id=${u.id}&type=archive&first=5`)).data ?? []).find(x => 'tw:' + x.stream_id === r.video_id)
    if (v) up.push(env.DB.prepare('UPDATE streams SET url=?2 WHERE video_id=?1').bind(r.video_id, v.url))
  }
  if (up.length) await env.DB.batch(up)
}
function holodexRow(v, pid, source) {
  const start = v.start_actual, end = v.status === 'past' ? (v.end_actual ?? null) : null
  if (!start || (v.status !== 'past' && v.status !== 'live')) return null
  if (start >= EV_END || (end && end < EV_START)) return null
  const by = matchDV('YouTube', { title: v.title, description: v.description ?? null })
  return { id: v.id, pid, title: v.title ?? null, url: 'https://www.youtube.com/watch?v=' + v.id, start, end, dur: end ? (v.duration || durS(start, end)) : null, status: end ? 'ended' : 'live', source, by }
}
function upsertExact(env, r, now) {
  return env.DB.prepare(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by)
    VALUES (?1,?2,'YouTube',?3,?4,?5,?6,?7,NULL,?8,?9,?10,?11,?12)
    ON CONFLICT(video_id) DO UPDATE SET participant_id=excluded.participant_id,title=excluded.title,start_at=excluded.start_at,
      end_at=CASE WHEN excluded.status='ended' THEN excluded.end_at ELSE streams.end_at END,
      duration_s=CASE WHEN excluded.status='ended' THEN excluded.duration_s ELSE streams.duration_s END,
      status=CASE WHEN excluded.status='ended' THEN 'ended' ELSE streams.status END,source=excluded.source,updated_at=excluded.updated_at,
      is_districtv=COALESCE(excluded.is_districtv,streams.is_districtv),dv_matched_by=COALESCE(excluded.dv_matched_by,streams.dv_matched_by)`)
    .bind(r.id, r.pid, r.title, r.url, r.start, r.end, r.dur, r.status, r.source, now, dvFlag(r.by), r.by)
}
async function reconcileStreams(env) {
  const { results } = await env.DB.prepare("SELECT participant_id, channel_id FROM channels WHERE platform='YouTube' ORDER BY participant_id").all()
  let cur = Number(await env.AV.get('streams:cursor')) || 0; if (cur >= results.length) cur = 0
  const chunk = results.slice(cur, cur + RECON_N), now = new Date().toISOString(), st = [], errs = []
  for (const c of chunk) {
    try {
      const r = await fetch(`https://holodex.net/api/v2/videos?channel_id=${c.channel_id}&type=stream&from=${FETCH_FROM}&to=${EV_END}&limit=50&include=live_info,description`, { headers: HDX(env) })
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
  const from = iso(u.searchParams.get('from'), EV_START), to = iso(u.searchParams.get('to'), EV_END), dv = u.searchParams.get('dv') === '1'
  const c = caches.default, k = new Request(`${u.origin}/api/streams?from=${from}&to=${to}&dv=${dv ? 1 : 0}&v=3`)
  // Zone cache rules ignore s-maxage and the zone Browser Cache TTL rewrites max-age, so: age-check the edge copy
  // ourselves (2 min) and tell browsers no-store.
  let h = await c.match(k); if (h && Date.now() - Number(h.headers.get('x-cached-at')) > 120_000) h = null
  if (h) return new Response(h.body, { headers: { ...J1, 'cache-control': 'no-store' } })
  const { results } = await env.DB.prepare(`SELECT s.video_id id, s.participant_id pid, p.vtuber, p.character, p.group_name "group", p.avatar, s.platform, s.title, s.url,
      s.start_at start, s.end_at "end", s.duration_s duration, s.peak_viewers peak, s.status, s.is_districtv, s.dv_matched_by
    FROM streams s LEFT JOIN participants p ON p.id = s.participant_id
    WHERE s.start_at < ?2 AND COALESCE(s.end_at, ?3) > ?1 ORDER BY s.start_at`).bind(from, to, new Date().toISOString()).all()
  // Unchecked description: fall back to the title so the flag is always a boolean.
  const streams = results.map(({ is_districtv: f, dv_matched_by: by, ...x }) => ({ ...x, is_districtv: f == null ? dvText(x.title) : !!f, matched_by: by ?? (dvText(x.title) ? 'title' : null) })).filter(x => !dv || x.is_districtv)
  const json = JSON.stringify({ from, to, dv, event: { start: EV_START, end: EV_END }, attribution: 'Stream data from Holodex (https://holodex.net) & Twitch (https://www.twitch.tv)', streams })
  ctx.waitUntil(c.put(k, new Response(json, { headers: { ...J1, 'cache-control': 'public, s-maxage=120', 'x-cached-at': String(Date.now()) } })))
  return new Response(json, { headers: { ...J1, 'cache-control': 'no-store' } })
}
