// Live status, provider-agnostic. Each provider takes the channel rows for its platform and returns
// { [vtuber]: { platform, status: 'live'|'upcoming', title, url, viewers, start } }.
// YouTube via Holodex (https://holodex.net). Holodex API terms require attribution ("Stream data from Holodex"
// with a link to holodex.net) wherever this data is shown; the site footer carries it. Do not remove.
// Channels Holodex does not carry (channel lookup HTTP 404) fall back to the YouTube Data API when YOUTUBE_API_KEY
// is set. That key stays in the X-goog-api-key header. No key: those channels are left unchanged. Holodex still wins.
// Fallback live status matches Holodex: any current broadcast. The timeline stays DistrictV-only (dv=1).
// Twitch via Helix /streams?user_login=... (100 per call), app access token from client credentials cached in KV until
// shortly before expiry. Without TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET the provider is skipped (no error, nothing ended).
// A person live on both platforms keeps one entry (the one with more viewers); the other is listed under `also`.
const LIVE_KEY = 'live:v1', STALE_MS = 15 * 60 * 1000
const PROVIDERS = {
  async YouTube(rows, env, seen = [], extra) {
    if (!env.HOLODEX_API_KEY) throw new Error('HOLODEX_API_KEY not set')
    const by = Object.fromEntries(rows.map(r => [r.channel_id, r.vtuber])), pidOf = Object.fromEntries(rows.map(r => [r.channel_id, r.participant_id])), ids = Object.keys(by), out = {}, holoCh = []
    for (let i = 0; i < ids.length; i += 50) {
      const r = await fetch('https://holodex.net/api/v2/users/live?channels=' + ids.slice(i, i + 50).join(','), { headers: { 'X-APIKEY': env.HOLODEX_API_KEY, 'user-agent': 'districtv-tracker (danirukun.com)' } })
      if (!r.ok) throw new Error('holodex ' + r.status + ' ' + (await r.text()).slice(0, 160).replace(/\s+/g, ' '))
      for (const v of await r.json()) {
        const ch = v.channel?.id ?? v.channel_id, who = by[ch]; if (!who || (v.status !== 'live' && v.status !== 'upcoming')) continue
        if (ch) holoCh.push(ch)
        if (v.status === 'live') seen.push({ id: v.id, pid: pidOf[ch], platform: 'YouTube', title: v.title, url: 'https://www.youtube.com/watch?v=' + v.id, start: v.start_actual ?? null, viewers: v.live_viewers ?? null })
        const cur = out[who]; if (cur?.status === 'live' && v.status !== 'live') continue
        if (cur?.status === 'live' && v.status === 'live' && (cur.viewers ?? 0) >= (v.live_viewers ?? 0)) continue
        if (cur?.status === 'upcoming' && v.status === 'upcoming' && cur.start <= (v.start_scheduled ?? '')) continue
        out[who] = { platform: 'YouTube', status: v.status, title: v.title, url: 'https://www.youtube.com/watch?v=' + v.id, viewers: v.live_viewers ?? null, start: v.start_actual ?? v.start_scheduled ?? null }
      }
    }
    // Holodex answered. A fallback error must not fail this provider (that would freeze every YouTube end).
    try {
      const fb = await youtubeFallbackPoll(env, rows, holoCh)
      const have = new Set(seen.map(v => v.id))
      for (const v of fb.seen) if (!have.has(v.id)) seen.push(v)
      for (const [who, e] of Object.entries(fb.people)) if (!out[who]) out[who] = e
      if (extra) { extra.keep.push(...fb.keep); extra.exact.push(...fb.exact) }
    } catch (e) { await env.AV.put('yt:err', JSON.stringify({ at: new Date().toISOString(), error: clipErr(env, e?.message ?? e) })) }
    return out
  },
  async Twitch(rows, env, seen = []) {
    if (!env.TWITCH_CLIENT_ID || !env.TWITCH_CLIENT_SECRET) return SKIP
    const by = Object.fromEntries(rows.map(r => [r.channel_id.toLowerCase(), r])), logins = Object.keys(by), out = {}
    for (let i = 0; i < logins.length; i += 100) {
      const q = 'https://api.twitch.tv/helix/streams?first=100&' + logins.slice(i, i + 100).map(l => 'user_login=' + encodeURIComponent(l)).join('&')
      for (const v of (await helix(env, q)).data ?? []) {
        const row = by[String(v.user_login).toLowerCase()]; if (!row || v.type !== 'live') continue
        const url = 'https://www.twitch.tv/' + v.user_login
        seen.push({ id: 'tw:' + v.id, pid: row.participant_id, platform: 'Twitch', title: v.title, url, start: v.started_at ?? null, viewers: v.viewer_count ?? null, tags: v.tags ?? [], userId: v.user_id })
        out[row.vtuber] = { platform: 'Twitch', status: 'live', title: v.title, url, viewers: v.viewer_count ?? null, start: v.started_at ?? null }
      }
    }
    return out
  },
}
const SKIP = Symbol('skip')
async function twitchToken(env, fresh) {
  if (!fresh) { const c = await env.AV.get('twitch:token', 'json'); if (c?.t && c.exp > Date.now() + 60_000) return c.t }
  const r = await fetch(`https://id.twitch.tv/oauth2/token?client_id=${encodeURIComponent(env.TWITCH_CLIENT_ID)}&client_secret=${encodeURIComponent(env.TWITCH_CLIENT_SECRET)}&grant_type=client_credentials`, { method: 'POST' })
  if (!r.ok) throw new Error('twitch token ' + r.status)
  const j = await r.json(), exp = Date.now() + (j.expires_in ?? 3600) * 1000
  await env.AV.put('twitch:token', JSON.stringify({ t: j.access_token, exp }), { expirationTtl: Math.max(60, (j.expires_in ?? 3600) - 300) })
  return j.access_token
}
async function helix(env, url) {
  for (let n = 0; n < 2; n++) {
    const r = await fetch(url, { headers: { 'Client-Id': env.TWITCH_CLIENT_ID, authorization: 'Bearer ' + await twitchToken(env, n > 0) } })
    if (r.status === 401 && n === 0) continue
    if (!r.ok) throw new Error('helix ' + r.status + ' ' + (await r.text()).slice(0, 160).replace(/\s+/g, ' '))
    return r.json()
  }
}
const merge = (people, add) => { for (const [who, e] of Object.entries(add)) { const cur = people[who]
  if (!cur) { people[who] = e; continue }
  const curWins = (cur.status === 'live') !== (e.status === 'live') ? cur.status === 'live' : (cur.viewers ?? 0) >= (e.viewers ?? 0)
  const [win, lose] = curWins ? [cur, e] : [e, cur]; const { also = [], ...l } = lose
  people[who] = { ...win, also: [...(win.also ?? []), ...(l.status === 'live' ? [{ platform: l.platform, url: l.url, viewers: l.viewers ?? null }] : []), ...also] } } }
async function pollLive(env) {
  const { results } = await env.DB.prepare('SELECT c.platform, c.channel_id, c.participant_id, p.vtuber FROM channels c JOIN participants p ON p.id = c.participant_id').all()
  const people = {}, errors = {}, seen = [], ok = {}, skipped = [], extra = { keep: [], exact: [] }
  for (const [platform, fn] of Object.entries(PROVIDERS)) {
    try { const r = await fn(results.filter(r => r.platform === platform), env, seen, extra); if (r === SKIP) skipped.push(platform); else { merge(people, r); ok[platform] = true } } catch (e) { errors[platform] = String(e.message ?? e) }
  }
  // Stream history: never let it break the live snapshot.
  try { await recordStreams(env, seen, ok, extra) } catch (e) { await env.AV.put('streams:err', JSON.stringify({ at: new Date().toISOString(), error: String(e?.stack ?? e) })) }
  const prev = await env.AV.get(LIVE_KEY, 'json')
  // Keep the last good snapshot if every provider failed; /api/live drops it once it goes stale.
  if (!Object.keys(ok).length && Object.keys(errors).length && prev) { prev.errors = errors; prev.checkedAt = new Date().toISOString(); await env.AV.put(LIVE_KEY, JSON.stringify(prev)); return prev }
  const snap = { updatedAt: new Date().toISOString(), checkedAt: new Date().toISOString(), source: Object.keys(ok).join('+') || 'none', tracked: results.length, people, errors, skipped }
  await env.AV.put(LIVE_KEY, JSON.stringify(snap)); return snap
}
async function liveApi(r, env, ctx) {
  const c = caches.default, k = new Request(new URL('/api/live?v=2', r.url).href)
  let h = await c.match(k); if (h && Date.now() - Number(h.headers.get('x-cached-at')) > 60_000) h = null // zone cache rules ignore s-maxage, so age-check ourselves
  if (h) return new Response(h.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
  let s = null; try { s = await env.AV.get(LIVE_KEY, 'json') } catch { }
  const fresh = s && Date.now() - Date.parse(s.updatedAt) < STALE_MS
  // Backstop for the cron: if the snapshot is older than 6 min, refresh it in the background (one at a time via a KV lock).
  if ((!s || Date.now() - Date.parse(s.checkedAt ?? s.updatedAt) > 6 * 60 * 1000) && !(await env.AV.get('live:lock'))) ctx.waitUntil(env.AV.put('live:lock', '1', { expirationTtl: 60 }).then(() => pollLive(env)).catch(x => env.AV.put('live:err', JSON.stringify({ at: new Date().toISOString(), error: String(x?.stack ?? x) }))))
  const body = { updatedAt: s?.updatedAt ?? null, stale: !fresh, attribution: 'Stream data from Holodex (https://holodex.net) & Twitch (https://www.twitch.tv)', people: fresh ? s.people : {} }
  // Edge copy lives 60s in caches.default; browsers must never cache it (the zone's Browser Cache TTL
  // rewrote max-age=300 to 86400, so clients kept showing day-old live status).
  const json = JSON.stringify(body)
  ctx.waitUntil(c.put(k, new Response(json, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, s-maxage=60', 'x-cached-at': String(Date.now()) } })))
  return new Response(json, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}
