// Stream history (D1 `streams`, migrations/0003_streams.sql + 0004_streams_districtv.sql).
// - recordStreams: called by the */5 live poll with the live YouTube videos it saw; upserts them, marks streams that
//   dropped off the live list as ended (only when the YouTube provider succeeded), and fetches descriptions for up to
//   DESC_PER_POLL live streams whose DistrictV match is still unknown.
// - reconcileStreams: twice a day (cron "*/20 6,18 * * *", 30 channels per run via a KV cursor) asks Holodex
//   /api/v2/videos per channel (with descriptions) for streams since the event start and writes exact start/end + DV match.
//   An empty list plus channel HTTP 404 is a channel Holodex does not carry. Those use the YouTube Data API
//   (liveStreamingDetails only). Empty list plus HTTP 200 stays on Holodex. 5xx/429 leaves the cached gap unchanged.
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

async function recordStreams(env, seen, providerOk, extra = {}) {
  const now = new Date().toISOString(), st = []
  for (const v of seen) { const by = matchDV(v.platform, v); st.push(env.DB.prepare(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by)
    VALUES (?1,?2,?3,?4,?5,?6,NULL,NULL,?7,'live','poll',?8,?9,?10)
    ON CONFLICT(video_id) DO UPDATE SET title=excluded.title,start_at=COALESCE(streams.start_at,excluded.start_at),end_at=NULL,duration_s=NULL,
      peak_viewers=MAX(COALESCE(streams.peak_viewers,0),COALESCE(excluded.peak_viewers,0)),status='live',updated_at=excluded.updated_at,
      dv_matched_by=CASE WHEN excluded.platform='Twitch' THEN (CASE WHEN streams.dv_matched_by IN ('title','tags') AND excluded.dv_matched_by='none' THEN streams.dv_matched_by ELSE excluded.dv_matched_by END) WHEN excluded.dv_matched_by='title' THEN 'title' WHEN streams.dv_matched_by='title' THEN NULL ELSE streams.dv_matched_by END,
      is_districtv=CASE WHEN excluded.platform='Twitch' THEN (CASE WHEN streams.dv_matched_by IN ('title','tags') THEN 1 ELSE excluded.is_districtv END) WHEN excluded.dv_matched_by='title' THEN 1 WHEN streams.dv_matched_by='title' THEN NULL ELSE streams.is_districtv END`)
    .bind(v.id, v.pid, v.platform, v.title ?? null, v.url, v.start ?? now, v.viewers ?? null, now, dvFlag(by), by)) }
  // End streams that dropped off a provider's live list, only for providers that answered this poll.
  // extra.keep: fallback lives we could not recheck (quota, timeout, no key). extra.exact: API actualEndTime,
  // applied after this update so a poll clock is not stored as the end.
  const okMap = typeof providerOk === 'object' && providerOk ? providerOk : { YouTube: !!providerOk }
  const hold = new Set([...(extra.keep ?? []), ...(extra.exact ?? []).map(r => r.id)].filter(Boolean))
  for (const pf of ['YouTube', 'Twitch']) if (okMap[pf]) {
    const ids = seen.filter(v => v.platform === pf).map(v => v.id)
    if (pf === 'YouTube') for (const id of hold) ids.push(id)
    st.push(env.DB.prepare(`UPDATE streams SET status='ended',end_at=?1,duration_s=CAST((julianday(?1)-julianday(start_at))*86400 AS INTEGER),updated_at=?1
      WHERE status='live' AND platform=?3 AND video_id NOT IN (SELECT value FROM json_each(?2))`).bind(now, JSON.stringify(ids), pf))
  }
  for (const r of extra.exact ?? []) st.push(upsertExact(env, r, now))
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
  if (okMap.Twitch) try { await twitchArchiveBackfill(env) } catch { }
}
// Ended Twitch streams: swap the channel link for the VOD (Helix /videos type=archive carries stream_id). Up to 5 per poll,
// only streams that ended in the last 6 hours (VODs appear right after; older ones without a VOD keep the channel link).
// twitchArchiveBackfill reads the same Helix videos list for archives the live poll never saw. The row id is tw:<stream_id>,
// the same id live capture uses, so a later live row and this VOD stay one record. view_count is not a peak.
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
const TW_ARCHIVE_N = 5
function twitchDur(s) {
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(String(s ?? '').trim())
  if (!m || (!m[1] && !m[2] && !m[3])) return null
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
}
function twitchArchiveRow(v, pid) {
  const streamId = v?.stream_id ? String(v.stream_id) : ''
  const start = v?.created_at || null
  const dur = twitchDur(v?.duration)
  if (!streamId || !start || Number.isNaN(Date.parse(start)) || dur == null) return null
  const end = new Date(Date.parse(start) + dur * 1000).toISOString()
  if (start >= EV_END || end < EV_START) return null
  const by = matchDV('Twitch', { title: v.title, tags: [] })
  if (!by || by === 'none') return null
  return { id: 'tw:' + streamId, pid, title: v.title ?? null, url: v.url || ('https://www.twitch.tv/videos/' + v.id), start, end, dur, by }
}
function upsertTwitchArchive(env, r, now) {
  return env.DB.prepare(`INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by)
    VALUES (?1,?2,'Twitch',?3,?4,?5,?6,?7,NULL,'ended','twitch-archive',?8,?9,?10)
    ON CONFLICT(video_id) DO UPDATE SET url=CASE WHEN streams.status='live' OR streams.url LIKE '%/videos/%' THEN streams.url ELSE excluded.url END,
      updated_at=CASE WHEN streams.status='live' OR streams.url LIKE '%/videos/%' THEN streams.updated_at ELSE excluded.updated_at END`)
    .bind(r.id, r.pid, r.title, r.url, r.start, r.end, r.dur, now, dvFlag(r.by), r.by)
}
// Helix Get Videos (type=archive), one page of 20, at most TW_ARCHIVE_N channels per poll. Documented fields only:
// https://dev.twitch.tv/docs/api/reference/#get-videos — created_at, duration, stream_id, url, title. Not view_count.
async function twitchArchiveBackfill(env) {
  if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) return
  const { results } = await env.DB.prepare("SELECT participant_id, channel_id FROM channels WHERE platform='Twitch' ORDER BY participant_id").all()
  if (!results.length) return
  let cur = Number(await env.AV.get('tw:archive:cursor')) || 0
  if (cur >= results.length) cur = 0
  const n = Math.min(TW_ARCHIVE_N, results.length), batch = []
  for (let i = 0; i < n; i++) batch.push(results[(cur + i) % results.length])
  let advanced = n
  const now = new Date().toISOString(), st = []
  for (let i = 0; i < batch.length; i++) {
    const c = batch[i]
    try {
      const u = (await helix(env, 'https://api.twitch.tv/helix/users?login=' + encodeURIComponent(c.channel_id))).data?.[0]
      if (!u?.id) continue
      const vids = (await helix(env, `https://api.twitch.tv/helix/videos?user_id=${encodeURIComponent(u.id)}&type=archive&first=20`)).data ?? []
      for (const v of vids) { const row = twitchArchiveRow(v, c.participant_id); if (row) st.push(upsertTwitchArchive(env, row, now)) }
    } catch (e) {
      advanced = i
      await env.AV.put('tw:archive:err', JSON.stringify({ at: now, error: clipErr(env, e?.message ?? e) }))
      break
    }
  }
  if (st.length) await env.DB.batch(st)
  await env.AV.put('tw:archive:cursor', String((cur + advanced) % results.length))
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
  const state = await loadYt(env)
  for (const c of chunk) {
    try {
      const r = await fetch(`https://holodex.net/api/v2/videos?channel_id=${c.channel_id}&type=stream&from=${FETCH_FROM}&to=${EV_END}&limit=50&include=live_info,description`, { headers: HDX(env) })
      if (!r.ok) { errs.push(c.participant_id + ':' + r.status); continue }
      const vs = await r.json()
      if (!Array.isArray(vs)) { errs.push(c.participant_id + ':bad'); continue }
      if (vs.length) {
        delete state.absent[c.channel_id]; state.present[c.channel_id] = { at: now }
        for (const v of vs) { const row = holodexRow(v, c.participant_id, 'reconcile'); if (row) st.push(upsertExact(env, row, now)) }
        continue
      }
      const gap = await hdxChannel(env, c.channel_id)
      if (gap === 'error') { errs.push(c.participant_id + ':hdx'); continue }
      if (gap === 'present') { delete state.absent[c.channel_id]; state.present[c.channel_id] = { at: now }; continue }
      state.absent[c.channel_id] = { pid: c.participant_id, at: now }; delete state.present[c.channel_id]
      if (!env.YOUTUBE_API_KEY || state.cooldownUntil > Date.now()) continue
      try {
        for (const row of await youtubeHistory(env, state, c)) st.push(upsertExact(env, row, now))
      } catch (e) {
        errs.push(c.participant_id + ':yt')
        await env.AV.put('yt:err', JSON.stringify({ at: now, error: clipErr(env, e?.message ?? e) }))
        state.cooldownUntil = Date.now() + (e?.badKey ? KEY_COOL_MS : COOL_MS)
      }
    } catch (e) { errs.push(c.participant_id + ':' + String(e.message ?? e)) }
  }
  if (st.length) await env.DB.batch(st)
  const next = cur + RECON_N >= results.length ? 0 : cur + RECON_N
  await env.AV.put('streams:cursor', String(next))
  await saveYt(env, state)
  await env.AV.put('streams:reconcile', JSON.stringify({ at: now, from: cur, channels: chunk.length, rows: st.length, errors: errs }))
}
const J1 = { 'content-type': 'application/json; charset=utf-8' }
async function streamsApi(r, env, ctx) {
  const u = new URL(r.url), iso = (x, d) => { const t = Date.parse(x ?? ''); return new Date(Number.isFinite(t) ? t : Date.parse(d)).toISOString() }
  const from = iso(u.searchParams.get('from'), EV_START), to = iso(u.searchParams.get('to'), EV_END), dv = u.searchParams.get('dv') === '1'
  const c = caches.default, k = new Request(`${u.origin}/api/streams?from=${from}&to=${to}&dv=${dv ? 1 : 0}&v=4`)
  // Zone cache rules ignore s-maxage and the zone Browser Cache TTL rewrites max-age, so: age-check the edge copy
  // ourselves (2 min) and tell browsers no-store.
  let h = await c.match(k); if (h && Date.now() - Number(h.headers.get('x-cached-at')) > 120_000) h = null
  if (h) return new Response(h.body, { headers: { ...J1, 'cache-control': 'no-store' } })
  const { results } = await env.DB.prepare(`SELECT s.video_id id, s.participant_id pid, p.vtuber, p.character, p.group_name "group", p.avatar, s.platform, s.title, s.url,
      s.start_at start, s.end_at "end", s.duration_s duration, s.peak_viewers peak, s.status, s.is_districtv, s.dv_matched_by
    FROM streams s LEFT JOIN participants p ON p.id = CASE WHEN s.participant_id = 'hirano-kokoro' THEN COALESCE((SELECT id FROM participants WHERE avatar = '/avatars/roro.webp' LIMIT 1), s.participant_id) ELSE s.participant_id END
    WHERE s.start_at < ?2 AND COALESCE(s.end_at, ?3) > ?1 ORDER BY s.start_at`).bind(from, to, new Date().toISOString()).all()
  // Unchecked description: fall back to the title so the flag is always a boolean.
  const streams = results.map(({ is_districtv: f, dv_matched_by: by, ...x }) => ({ ...x, is_districtv: f == null ? dvText(x.title) : !!f, matched_by: by ?? (dvText(x.title) ? 'title' : null) })).filter(x => !dv || x.is_districtv)
  const json = JSON.stringify({ from, to, dv, event: { start: EV_START, end: EV_END }, attribution: 'Stream data from Holodex (https://holodex.net) & Twitch (https://www.twitch.tv)', streams })
  ctx.waitUntil(c.put(k, new Response(json, { headers: { ...J1, 'cache-control': 'public, s-maxage=120', 'x-cached-at': String(Date.now()) } })))
  return new Response(json, { headers: { ...J1, 'cache-control': 'no-store' } })
}

// ---- YouTube Data API fallback (channels Holodex answers 404 for) ----
// Docs: https://developers.google.com/youtube/v3/docs/videos#liveStreamingDetails
// actualStartTime / actualEndTime / concurrentViewers are the only timings and viewer counts we store.
// playlist publishedAt is not a broadcast start. statistics.viewCount is not a peak. Quota: channels.list,
// playlistItems.list, and videos.list are 1 unit each. search.list (100 units) is not used.
const YT_STATE = 'yt:fallback:v1', CLASSIFY_N = 4, YT_POLL_N = 5
const ABSENT_MS = 6 * 3600 * 1000, PRESENT_MS = 24 * 3600 * 1000, COOL_MS = 15 * 60 * 1000, KEY_COOL_MS = 6 * 3600 * 1000
const HIST_BEFORE = new Date(Date.parse(EV_START) - 48 * 3600 * 1000).toISOString()
function clipErr(env, s) {
  let t = String(s ?? '').replace(/\s+/g, ' ')
  for (const k of [env?.YOUTUBE_API_KEY, env?.TWITCH_CLIENT_SECRET, env?.TWITCH_CLIENT_ID]) if (k && k.length >= 8) t = t.split(k).join('[redacted]')
  return t.replace(/([?&]key=)[^&\s]+/gi, '$1[redacted]').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 180)
}
function ytNum(x) { if (x == null || x === '') return null; const n = Number(x); return Number.isInteger(n) && n >= 0 ? n : null }
async function loadYt(env) {
  const s = await env.AV.get(YT_STATE, 'json')
  const base = { absent: {}, present: {}, uploads: {}, cooldownUntil: 0, cursor: 0 }
  if (!s || typeof s !== 'object') return base
  return { ...base, ...s, absent: { ...(s.absent ?? {}) }, present: { ...(s.present ?? {}) }, uploads: { ...(s.uploads ?? {}) } }
}
const saveYt = (env, state) => env.AV.put(YT_STATE, JSON.stringify(state))
async function hdxChannel(env, id) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000)
  try {
    const r = await fetch('https://holodex.net/api/v2/channels/' + encodeURIComponent(id), { headers: HDX(env), signal: ac.signal })
    const status = r.status, ok = r.ok
    try { await r.body?.cancel?.() } catch { /* response body is not needed */ }
    if (status === 404) return 'absent'
    if (ok) return 'present'
    return 'error'
  } catch { return 'error' }
  finally { clearTimeout(t) }
}
async function ytGet(env, url) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000)
  try {
    const r = await fetch(url, { headers: { 'X-goog-api-key': env.YOUTUBE_API_KEY, accept: 'application/json' }, signal: ac.signal })
    const text = await r.text()
    if (r.ok) return JSON.parse(text)
    let reason = ''
    try { reason = JSON.parse(text)?.error?.errors?.[0]?.reason ?? '' } catch { /* non-JSON error page */ }
    const err = new Error(clipErr(env, 'youtube ' + r.status + ' ' + reason + ' ' + text.slice(0, 120)))
    err.quota = r.status === 429 || reason === 'quotaExceeded' || reason === 'rateLimitExceeded'
    err.badKey = reason === 'keyInvalid' || reason === 'accessNotConfigured'
    throw err
  } catch (e) {
    if (e?.quota || e?.badKey) throw e
    throw new Error(clipErr(env, e?.name === 'AbortError' ? 'youtube timeout' : (e?.message ?? e)))
  } finally { clearTimeout(t) }
}
async function liveIdsFor(env, pids) {
  const ids = [...new Set(pids.filter(Boolean))]
  if (!ids.length) return []
  const { results } = await env.DB.prepare(`SELECT video_id FROM streams WHERE platform='YouTube' AND status='live' AND participant_id IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify(ids)).all()
  return results.map(r => r.video_id)
}
function playlistIds(items, dvOnly) {
  const ids = []
  for (const it of items ?? []) {
    const id = it.contentDetails?.videoId || it.snippet?.resourceId?.videoId
    if (!id) continue
    if (dvOnly) {
      const by = matchDV('YouTube', { title: it.snippet?.title ?? '', description: it.snippet?.description ?? '' })
      if (!by || by === 'none') continue
    }
    ids.push(id)
  }
  return ids
}
const dvIds = items => playlistIds(items, true)
async function playlistItems(env, state, channelId, maxResults, pages) {
  let playlistId = state.uploads[channelId]
  if (!playlistId) {
    const ch = await ytGet(env, 'https://www.googleapis.com/youtube/v3/channels?part=contentDetails&id=' + encodeURIComponent(channelId) + '&maxResults=1')
    playlistId = ch.items?.[0]?.contentDetails?.relatedPlaylists?.uploads || null
    if (!playlistId) throw new Error('youtube uploads playlist missing')
    state.uploads[channelId] = playlistId
  }
  const items = []
  let token = ''
  for (let p = 0; p < pages; p++) {
    let url = 'https://www.googleapis.com/youtube/v3/playlistItems?part=snippet,contentDetails&maxResults=' + maxResults + '&playlistId=' + encodeURIComponent(playlistId)
    if (token) url += '&pageToken=' + encodeURIComponent(token)
    const page = await ytGet(env, url)
    const chunk = page.items ?? []
    items.push(...chunk)
    token = page.nextPageToken || ''
    if (!token) break
    let oldest = ''
    for (const it of chunk) { const ts = it.contentDetails?.videoPublishedAt || it.snippet?.publishedAt || ''; if (ts && (!oldest || ts < oldest)) oldest = ts }
    if (oldest && oldest < HIST_BEFORE) break
  }
  return items
}
async function ytVideos(env, ids) {
  if (!ids.length) return []
  const data = await ytGet(env, 'https://www.googleapis.com/youtube/v3/videos?part=snippet,liveStreamingDetails&maxResults=50&id=' + ids.slice(0, 50).map(encodeURIComponent).join(','))
  return data.items ?? []
}
export function ytRowsFromApi(items, pid) {
  const out = []
  for (const v of items ?? []) {
    if (!v?.id) continue
    const start = v.liveStreamingDetails?.actualStartTime || null
    if (!start) continue
    const end = v.liveStreamingDetails?.actualEndTime || null
    if (start >= EV_END || (end && end < EV_START)) continue
    const title = v.snippet?.title ?? ''
    const description = v.snippet && 'description' in v.snippet ? v.snippet.description : null
    const by = matchDV('YouTube', { title, description })
    if (!by || by === 'none') continue
    const live = v.snippet?.liveBroadcastContent === 'live' && !end
    out.push({ id: v.id, pid, title, description, url: 'https://www.youtube.com/watch?v=' + v.id, start, end: end || null, dur: end ? durS(start, end) : null, status: end ? 'ended' : live ? 'live' : 'open', by, viewers: live ? ytNum(v.liveStreamingDetails?.concurrentViewers) : null, source: 'youtube' })
  }
  return out
}
const exactRow = p => ({ id: p.id, pid: p.pid, title: p.title, url: p.url, start: p.start, end: p.end, dur: p.dur, status: 'ended', source: 'youtube', by: p.by })
// Live status matches Holodex: any current broadcast, DistrictV or not. Ended history stays DistrictV-only
// unless that video was already live (then actualEndTime closes it). Timeline reads dv=1.
function ytPollRows(items, pid) {
  const out = []
  for (const v of items ?? []) {
    if (!v?.id) continue
    const start = v.liveStreamingDetails?.actualStartTime || null
    if (!start) continue
    const end = v.liveStreamingDetails?.actualEndTime || null
    if (start >= EV_END || (end && end < EV_START)) continue
    const title = v.snippet?.title ?? ''
    const description = v.snippet && 'description' in v.snippet ? v.snippet.description : null
    const by = matchDV('YouTube', { title, description: description ?? '' }) || 'none'
    const live = v.snippet?.liveBroadcastContent === 'live' && !end
    if (!live && by === 'none') continue
    out.push({ id: v.id, pid, title, description: description ?? '', url: 'https://www.youtube.com/watch?v=' + v.id, start, end: end || null, dur: end ? durS(start, end) : null, status: end ? 'ended' : live ? 'live' : 'open', by, viewers: live ? ytNum(v.liveStreamingDetails?.concurrentViewers) : null })
  }
  return out
}
async function noteYt(env, e) { await env.AV.put('yt:err', JSON.stringify({ at: new Date().toISOString(), error: clipErr(env, e?.message ?? e) })) }
async function youtubeHistory(env, state, c) {
  const items = await playlistItems(env, state, c.channel_id, 50, 2)
  const vids = await ytVideos(env, [...new Set(dvIds(items))].slice(0, 50))
  return ytRowsFromApi(vids, c.participant_id).filter(p => p.status === 'live' || p.status === 'ended').map(p => p.status === 'live' ? { id: p.id, pid: p.pid, title: p.title, url: p.url, start: p.start, end: null, dur: null, status: 'live', source: 'youtube', by: p.by } : exactRow(p))
}
async function youtubeFallbackPoll(env, rows, holoChannels = []) {
  const state = await loadYt(env), seen = [], people = {}, exact = [], keep = []
  const protect = async pids => { keep.push(...await liveIdsFor(env, pids)) }
  try {
    const nowIso = new Date().toISOString(), now = Date.now()
    for (const id of holoChannels) { if (!id) continue; state.present[id] = { at: nowIso }; delete state.absent[id] }
    const due = rows.filter(r => {
      const a = state.absent[r.channel_id], p = state.present[r.channel_id]
      if (a && now - Date.parse(a.at) < ABSENT_MS) return false
      if (p && now - Date.parse(p.at) < PRESENT_MS) return false
      return true
    }).sort((a, b) => a.channel_id < b.channel_id ? -1 : a.channel_id > b.channel_id ? 1 : 0).slice(0, CLASSIFY_N)
    for (const r of due) {
      const gap = await hdxChannel(env, r.channel_id)
      if (gap === 'error') break
      const at = new Date().toISOString()
      if (gap === 'absent') { state.absent[r.channel_id] = { pid: r.participant_id, at }; delete state.present[r.channel_id] }
      else { state.present[r.channel_id] = { at }; delete state.absent[r.channel_id] }
    }
    const absentRows = rows.filter(r => state.absent[r.channel_id]).sort((a, b) => a.channel_id < b.channel_id ? -1 : 1)
    if (!env.YOUTUBE_API_KEY || state.cooldownUntil > now) { await protect(absentRows.map(r => r.participant_id)); await saveYt(env, state); return { seen, people, keep, exact } }
    const n = absentRows.length, start = n ? (state.cursor || 0) % n : 0, batch = []
    for (let i = 0; i < Math.min(YT_POLL_N, n); i++) batch.push(absentRows[(start + i) % n])
    state.cursor = n ? (start + batch.length) % n : 0
    const inBatch = new Set(batch.map(r => r.channel_id))
    await protect(absentRows.filter(r => !inBatch.has(r.channel_id)).map(r => r.participant_id))
    for (let i = 0; i < batch.length; i++) {
      const row = batch[i]
      try {
        const items = await playlistItems(env, state, row.channel_id, 15, 1)
        const existing = await liveIdsFor(env, [row.participant_id])
        const ids = [...new Set([...playlistIds(items, false), ...existing])].slice(0, 50)
        const vids = await ytVideos(env, ids)
        const returned = new Set(vids.map(v => v.id))
        const parsed = ytPollRows(vids, row.participant_id)
        for (const id of existing) if (!returned.has(id)) keep.push(id)
        for (const p of parsed) {
          if (p.status === 'live') {
            seen.push({ id: p.id, pid: p.pid, platform: 'YouTube', title: p.title, description: p.description ?? '', url: p.url, start: p.start, viewers: p.viewers })
            const cur = people[row.vtuber]
            if (!cur || (p.viewers ?? 0) > (cur.viewers ?? 0)) people[row.vtuber] = { platform: 'YouTube', status: 'live', title: p.title, url: p.url, viewers: p.viewers, start: p.start }
          } else if (p.status === 'ended') exact.push(exactRow(p))
          else keep.push(p.id)
        }
      } catch (e) {
        await noteYt(env, e)
        state.cooldownUntil = Date.now() + (e?.badKey ? KEY_COOL_MS : COOL_MS)
        await protect(batch.slice(i).map(r => r.participant_id))
        break
      }
    }
    await saveYt(env, state)
    return { seen, people, keep, exact }
  } catch (e) {
    await noteYt(env, e)
    try { await protect(rows.filter(r => state.absent[r.channel_id]).map(r => r.participant_id)) } catch { /* keep the ids already collected */ }
    try { await saveYt(env, state) } catch { /* KV write failed; the live rows stay protected for this poll */ }
    return { seen, people, keep, exact }
  }
}
