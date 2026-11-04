// Live status, provider-agnostic. Each provider takes the channel rows for its platform and returns
// { [vtuber]: { platform, status: 'live'|'upcoming', title, url, viewers, start } }.
// YouTube via Holodex (https://holodex.net). Holodex API terms require attribution ("Live data from Holodex"
// with a link to holodex.net) wherever this data is shown; the site footer carries it. Do not remove.
// Twitch: add a `Twitch` provider (Helix /streams?user_login=...) and channel rows with platform 'Twitch'.
const LIVE_KEY = 'live:v1', STALE_MS = 15 * 60 * 1000
const PROVIDERS = {
  async YouTube(rows, env, seen = []) {
    if (!env.HOLODEX_API_KEY) throw new Error('HOLODEX_API_KEY not set')
    const by = Object.fromEntries(rows.map(r => [r.channel_id, r.vtuber])), pidOf = Object.fromEntries(rows.map(r => [r.channel_id, r.participant_id])), ids = Object.keys(by), out = {}
    for (let i = 0; i < ids.length; i += 50) {
      const r = await fetch('https://holodex.net/api/v2/users/live?channels=' + ids.slice(i, i + 50).join(','), { headers: { 'X-APIKEY': env.HOLODEX_API_KEY, 'user-agent': 'districtv-tracker (danirukun.com)' } })
      if (!r.ok) throw new Error('holodex ' + r.status + ' ' + (await r.text()).slice(0, 160).replace(/\s+/g, ' '))
      for (const v of await r.json()) {
        const ch = v.channel?.id ?? v.channel_id, who = by[ch]; if (!who || (v.status !== 'live' && v.status !== 'upcoming')) continue
        if (v.status === 'live') seen.push({ id: v.id, pid: pidOf[ch], platform: 'YouTube', title: v.title, url: 'https://www.youtube.com/watch?v=' + v.id, start: v.start_actual ?? null, viewers: v.live_viewers ?? null })
        const cur = out[who]; if (cur?.status === 'live' && v.status !== 'live') continue
        if (cur?.status === 'live' && v.status === 'live' && (cur.viewers ?? 0) >= (v.live_viewers ?? 0)) continue
        if (cur?.status === 'upcoming' && v.status === 'upcoming' && cur.start <= (v.start_scheduled ?? '')) continue
        out[who] = { platform: 'YouTube', status: v.status, title: v.title, url: 'https://www.youtube.com/watch?v=' + v.id, viewers: v.live_viewers ?? null, start: v.start_actual ?? v.start_scheduled ?? null }
      }
    }
    return out
  },
}
async function pollLive(env) {
  const { results } = await env.DB.prepare('SELECT c.platform, c.channel_id, c.participant_id, p.vtuber FROM channels c JOIN participants p ON p.id = c.participant_id').all()
  const people = {}, errors = {}, seen = []
  for (const [platform, fn] of Object.entries(PROVIDERS)) {
    try { Object.assign(people, await fn(results.filter(r => r.platform === platform), env, seen)) } catch (e) { errors[platform] = String(e.message ?? e) }
  }
  // Stream history: never let it break the live snapshot.
  try { await recordStreams(env, seen, !errors.YouTube) } catch (e) { await env.AV.put('streams:err', JSON.stringify({ at: new Date().toISOString(), error: String(e?.stack ?? e) })) }
  const prev = await env.AV.get(LIVE_KEY, 'json')
  // Keep the last good snapshot if every provider failed; /api/live drops it once it goes stale.
  if (Object.keys(errors).length === Object.keys(PROVIDERS).length && prev) { prev.errors = errors; prev.checkedAt = new Date().toISOString(); await env.AV.put(LIVE_KEY, JSON.stringify(prev)); return prev }
  const snap = { updatedAt: new Date().toISOString(), checkedAt: new Date().toISOString(), source: 'holodex', tracked: results.length, people, errors }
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
  const body = { updatedAt: s?.updatedAt ?? null, stale: !fresh, attribution: 'Live data from Holodex (https://holodex.net)', people: fresh ? s.people : {} }
  // Edge copy lives 60s in caches.default; browsers must never cache it (the zone's Browser Cache TTL
  // rewrote max-age=300 to 86400, so clients kept showing day-old live status).
  const json = JSON.stringify(body)
  ctx.waitUntil(c.put(k, new Response(json, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, s-maxage=60', 'x-cached-at': String(Date.now()) } })))
  return new Response(json, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}
