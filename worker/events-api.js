// GET /api/events. There is no write route. The routine writes KV through the MCP script.
import { asDoc, publicRead, paginateEntries, EVENT_LOG_KEY, EVENT_STATUS_KEY, DISCLAIMER, ATTRIBUTION } from './event-log-core.js'

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS })

export async function eventsApi(request, env, ctx) {
  if (request.method !== 'GET') return json({ ok: false, error: 'method' }, 405)
  const url = new URL(request.url)
  const limitRaw = url.searchParams.get('limit')
  const cursor = url.searchParams.get('cursor') ?? ''
  let state = null
  let status = null
  let statusError = false
  try { state = asDoc(await env.AV.get(EVENT_LOG_KEY, 'json')) } catch { return json({ ok: false, error: 'unavailable' }, 503) }
  try { status = asDoc(await env.AV.get(EVENT_STATUS_KEY, 'json')) } catch { statusError = true }
  const view = publicRead(state, statusError ? null : status)
  const page = paginateEntries(view.entries, limitRaw, cursor)
  if (page.error) return json({ ok: false, error: page.error }, 400)
  const body = {
    ok: true,
    disclaimer: DISCLAIMER,
    attribution: ATTRIBUTION,
    timezone: 'UTC',
    degraded: view.degraded,
    degradedReason: view.degraded ? 'stored document is not valid' : null,
    statusUnavailable: statusError,
    lastSuccessAt: view.lastSuccessAt,
    status: view.status,
    page: { limit: page.limit, nextCursor: page.nextCursor, total: page.total },
    entries: page.entries,
  }
  const payload = JSON.stringify(body)
  const edge = typeof caches !== 'undefined' ? caches?.default : null
  if (edge) {
    const cacheKey = new Request(`${url.origin}/api/events?limit=${page.limit}&cursor=${encodeURIComponent(cursor)}&v=1`)
    try {
      const hit = await edge.match(cacheKey)
      if (hit) return new Response(hit.body, { headers: JSON_HEADERS })
    } catch { /* a cache miss is not a data failure */ }
    try { ctx.waitUntil(edge.put(cacheKey, new Response(payload, { headers: { ...JSON_HEADERS, 'cache-control': 'public, s-maxage=60', 'x-cached-at': String(Date.now()) } })).catch(() => {})) } catch { /* local preview has no edge cache */ }
  }
  return new Response(payload, { headers: JSON_HEADERS })
}
