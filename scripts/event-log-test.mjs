// Event log publish rules, rank overrides, and GET /api/events.
// node scripts/event-log-test.mjs
import fs from 'node:fs'
import vm from 'node:vm'
import { buildSyncSql, SYNC_DELETES } from './db-sync.mjs'
import { buildExecuteSource } from './event-log-connector.mjs'
import { assertEventLogBundle } from './assert-event-log-bundle.mjs'

let fail = 0
const ok = (label, cond, extra = '') => {
  if (!cond) fail++
  const tail = extra === '' ? '' : '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${tail}`)
}

const core = await import('../worker/event-log-core.js')
const { applyPublish, runPublish, applyRankOverrides, rankOverridesOf, paginateEntries, peopleForEntry, validateEntry, SEED, EVENT_LOG_KEY, EVENT_STATUS_KEY, KV_NAMESPACE_ID } = core
const { eventsApi } = await import('../worker/events-api.js')

const NOW = '2026-11-07T13:00:00Z'
const FINANA_URL = 'https://x.com/FinanaRyugu/status/2118666175559106714'
const FINANA_AT = '2026-11-06T11:25:53Z'

const entry = (over = {}) => ({
  kind: 'promotion',
  framing: 'roleplay',
  summary: 'Finana Ryugu promoted to Officer',
  subjects: [{ vtuber: 'Finana Ryugu', character: 'Clover Field', participantId: 'finana-ryugu' }],
  sources: [{ url: FINANA_URL, postedAt: FINANA_AT, author: 'FinanaRyugu' }],
  postedAt: FINANA_AT,
  eventAtPrecision: 'post',
  model: 'Grok',
  note: 'Post time only. The post says Finana Ryugu is promoted to Officer. It does not give a separate time for the promotion.',
  ...over,
})

const check = (over = {}) => ({ op: 'check', checkedAt: NOW, entries: [], rankUpdates: [], ...over })

ok('seed key and namespace', EVENT_LOG_KEY === 'event-log:v1' && EVENT_STATUS_KEY === 'event-log:status' && KV_NAMESPACE_ID === '2a0ed014a88f4d3098b5c1755a0c4b72')
ok('seed summary and post time', SEED.entries[0].summary === 'Finana Ryugu promoted to Officer' && SEED.entries[0].postedAt === FINANA_AT && SEED.entries[0].sources[0].url === FINANA_URL)
ok('seed does not claim a check', SEED.lastSuccessAt == null && SEED.rankOverrides[0].rank === 'Officer' && SEED.rankOverrides[0].callSign == null && SEED.rankOverrides[0].occupation === 'Police')
ok('participants list is optional', validateEntry(entry()).ok && validateEntry(entry()).entry.participants == null)
ok('participants list is stored', validateEntry(entry({ participants: ['finana-ryugu', 'roro'] })).entry.participants.join() === 'finana-ryugu,roro')
ok('participants list rejects a bad id', validateEntry(entry({ participants: ['Finana'] })).error === 'invalid_participants')
const withPeople = applyPublish(null, null, check({ entries: [entry({ participants: ['finana-ryugu'] })] }), NOW)
const kept = applyPublish(withPeople.state, withPeople.status, check({ entries: [entry()] }), NOW)
ok('omitted participants list does not wipe a stored list', kept.ok && !kept.writeState && kept.state.entries.find(e => e.id === 'x:2118666175559106714').participants.join() === 'finana-ryugu')
const cast = [{ id: 'finana-ryugu', vtuber: 'Finana Ryugu', character: 'Clover Field', x: 'https://x.com/FinanaRyugu', avatar: '/avatars/finana-ryugu.webp' }, { vtuber: 'RORO', character: 'Ro Signal', x: 'https://x.com/hiranokokoroch', avatar: '/avatars/roro.webp' }, { id: 'other', vtuber: 'Other Person', character: 'Nobody', x: 'https://x.com/someone', avatar: '/avatars/other.webp' }]
ok('explicit participant ids win', peopleForEntry({ participants: ['roro'], summary: 'Finana Ryugu promoted to Officer', sources: [{ author: 'FinanaRyugu' }] }, cast).map(p => p.vtuber).join() === 'RORO')
ok('fallback matches a source handle and a name in the summary', peopleForEntry({ summary: 'Finana Ryugu promoted to Officer', sources: [{ author: 'FinanaRyugu' }] }, cast).map(p => p.vtuber).join() === 'Finana Ryugu')

const first = applyPublish(null, null, check(), NOW)
ok('empty key check writes the seed and the check time', first.ok && first.writeState && first.state.lastSuccessAt === NOW && first.state.entries.some(e => e.id === 'x:2118666175559106714'))
ok('empty check does not invent entries', first.state.entries.length === 1)

const again = applyPublish(first.state, first.status, check(), NOW)
ok('same check is idempotent', again.ok && !again.writeState && !again.writeStatus && again.state.revision === first.state.revision)

const newer = applyPublish(first.state, first.status, check({ checkedAt: '2026-11-07T14:00:00Z' }), '2026-11-07T14:00:00Z')
ok('newer empty check keeps entries and moves the check time', newer.ok && newer.writeState && newer.state.entries.length === 1 && newer.state.lastSuccessAt === '2026-11-07T14:00:00Z')

const otherUrl = 'https://x.com/ExampleUser/status/2118666175559106715'
const other = entry({
  kind: 'event',
  summary: 'DistrictV2 hosts a public meeting',
  subjects: [{ vtuber: 'Example User', character: null, participantId: 'example-user' }],
  sources: [{ url: otherUrl, postedAt: '2026-11-07T12:00:00Z', author: 'ExampleUser' }],
  postedAt: '2026-11-07T12:00:00Z',
  note: 'Post time only.',
})
const added = applyPublish(first.state, first.status, check({ entries: [other] }), NOW)
ok('upsert adds one entry', added.ok && added.writeState && added.state.entries.length === 2)
const repeat = applyPublish(added.state, added.status, check({ entries: [other] }), NOW)
ok('repeat upsert does not duplicate', repeat.ok && !repeat.writeState && added.state.entries.filter(e => e.sources.some(s => s.url === otherUrl)).length === 1)

const changed = applyPublish(added.state, added.status, check({ entries: [{ ...other, summary: 'DistrictV2 hosts a revised public meeting' }] }), NOW)
ok('same id updates the summary and keeps createdAt', changed.ok && changed.writeState && changed.state.entries.find(e => e.id === 'x:2118666175559106715').summary.startsWith('DistrictV2 hosts a revised') && changed.state.entries.find(e => e.id === 'x:2118666175559106715').createdAt === added.state.entries.find(e => e.id === 'x:2118666175559106715').createdAt)

const badUrl = applyPublish(first.state, first.status, check({ entries: [entry({ sources: [{ url: 'https://example.com/a', postedAt: FINANA_AT, author: 'FinanaRyugu' }], postedAt: FINANA_AT })] }), NOW)
ok('rejects a non-status URL', !badUrl.ok && badUrl.error === 'invalid_source' && !badUrl.writeState && badUrl.state === first.state)

const badDate = applyPublish(first.state, first.status, check({ entries: [entry({ postedAt: '2026-02-31T00:00:00Z', sources: [{ url: FINANA_URL, postedAt: '2026-02-31T00:00:00Z', author: 'FinanaRyugu' }] })] }), NOW)
ok('rejects an impossible date', !badDate.ok && !badDate.writeState)

const mismatch = applyPublish(first.state, first.status, check({ entries: [entry({ postedAt: '2026-11-06T12:00:00Z' })] }), NOW)
ok('rejects a post time that is not the source time', !mismatch.ok && mismatch.error === 'posted_at_mismatch')

const dash = applyPublish(first.state, first.status, check({ entries: [entry({ summary: 'Finana Ryugu promoted to Officer\u2014today' })] }), NOW)
ok('rejects an em dash', !dash.ok && dash.error === 'invalid_summary')

const framing = applyPublish(first.state, first.status, check({ entries: [entry({ framing: 'news' })] }), NOW)
ok('rejects a non-roleplay framing', !framing.ok && framing.error === 'invalid_framing')

const dupBatch = applyPublish(first.state, first.status, check({ entries: [other, { ...other }] }), NOW)
ok('rejects a duplicate id in one check', !dupBatch.ok && dupBatch.error === 'duplicate' && dupBatch.state.entries.length === 1)

const stolen = entry({
  summary: 'A second report of the same post',
  sources: [{ url: otherUrl, postedAt: '2026-11-07T12:00:00Z', author: 'ExampleUser' }, { url: FINANA_URL, postedAt: FINANA_AT, author: 'FinanaRyugu' }],
  postedAt: '2026-11-07T12:00:00Z',
})
const dupUrl = applyPublish(added.state, added.status, check({ entries: [stolen] }), NOW)
ok('rejects a source URL owned by another entry', !dupUrl.ok && dupUrl.error === 'duplicate')

const future = applyPublish(first.state, first.status, check({ checkedAt: '2026-11-07T13:10:00Z' }), NOW)
ok('rejects a check time too far ahead of the clock', !future.ok && future.error === 'invalid_checked_at')

const rank = {
  vtuber: 'Finana Ryugu',
  participantId: 'finana-ryugu',
  character: 'Clover Field',
  occupation: 'Police',
  rank: 'Officer',
  callSign: null,
  sourceUrl: FINANA_URL,
  postedAt: FINANA_AT,
  note: 'Rank from the public post. Occupation stays Police. Call sign is not set by this override.',
}
const withCall = applyPublish(first.state, first.status, check({ rankUpdates: [{ ...rank, callSign: '111' }] }), NOW)
ok('rejects a call sign on a rank update', !withCall.ok && withCall.error === 'call_sign' && !withCall.writeState)

const numeric = applyPublish(first.state, first.status, check({ rankUpdates: [{ ...rank, rank: '999' }] }), NOW)
ok('rejects a numeric rank', !numeric.ok && numeric.error === 'invalid_rank')

const failed = applyPublish(added.state, added.status, { op: 'fail', checkedAt: '2026-11-07T15:00:00Z', error: 'X search failed' }, '2026-11-07T15:00:00Z')
ok('failure keeps entries and the last success', failed.ok && !failed.writeState && failed.writeStatus && failed.state.entries.length === 2 && failed.state.lastSuccessAt === NOW && failed.status.lastStatus === 'failed' && failed.status.lastSuccessAt === NOW)

const rewind = applyPublish(added.state, failed.status, check({ checkedAt: '2026-11-07T12:00:00Z' }), NOW)
ok('an older check does not clear a newer failure', rewind.ok && !rewind.writeStatus && rewind.status.lastStatus === 'failed')

const memory = () => {
  const kv = new Map()
  return {
    kv,
    getState: async () => kv.has('state') ? structuredClone(kv.get('state')) : null,
    getStatus: async () => kv.has('status') ? structuredClone(kv.get('status')) : null,
    putState: async v => kv.set('state', structuredClone(v)),
    putStatus: async v => kv.set('status', structuredClone(v)),
  }
}
const io = memory()
const ran = await runPublish(io, check({ entries: [other] }), NOW)
ok('runPublish writes state and status', ran.ok && io.kv.get('state').entries.length === 2 && io.kv.get('status').lastStatus === 'ok')
const beforeRev = io.kv.get('state').revision
const stored = { ...io.kv.get('state'), revision: beforeRev + 1 }
io.kv.set('state', stored)
let reads = 0
const conflict = await runPublish({
  ...io,
  getState: async () => {
    reads += 1
    return reads === 1 ? { ...stored, revision: beforeRev } : stored
  },
}, check({ entries: [{ ...other, summary: 'DistrictV2 hosts a third public meeting' }] }), NOW)
ok('revision conflict writes nothing', !conflict.ok && conflict.error === 'conflict' && !JSON.stringify(io.kv.get('state')).includes('third'))

const people = [
  { id: 'finana-ryugu', vtuber: 'Finana Ryugu', role: 'Police', callSign: '999' },
  { id: 'blank', vtuber: 'Blank Sign', role: null, callSign: null },
  { id: 'medic', vtuber: 'Medic Person', role: 'Medic', callSign: null },
  { id: 'word', vtuber: 'Word Person', role: 'Officer', callSign: '12' },
]
const overrides = [
  SEED.rankOverrides[0],
  { ...SEED.rankOverrides[0], vtuber: 'Blank Sign', participantId: 'blank', rank: 'Cadet' },
  { ...SEED.rankOverrides[0], vtuber: 'Medic Person', participantId: 'medic', rank: 'Officer' },
  { ...SEED.rankOverrides[0], vtuber: 'Word Person', participantId: 'word', rank: 'Officer', occupation: 'Police' },
]
const merged = applyRankOverrides(people, overrides)
ok('Finana keeps Police, gains Officer, keeps 999', merged[0].role === 'Police' && merged[0].rank === 'Officer' && merged[0].callSign === '999' && merged[0].rankSource.url === FINANA_URL)
ok('unknown call sign stays null and empty occupation uses Police', merged[1].callSign == null && merged[1].role === 'Police' && merged[1].rank === 'Cadet')
ok('a different occupation stays, rank still applies', merged[2].role === 'Medic' && merged[2].rank === 'Officer')
ok('occupation is restored when the scrape copied the rank into the role', merged[3].role === 'Police' && merged[3].rank === 'Officer' && merged[3].callSign === '12')
ok('a bad call sign override is ignored', applyRankOverrides([{ vtuber: 'Finana Ryugu', role: 'Police', callSign: '999' }], [{ ...SEED.rankOverrides[0], callSign: '111' }])[0].rank == null)
ok('missing document uses the seed rank', rankOverridesOf(null)[0].vtuber === 'Finana Ryugu')

const sql = buildSyncSql({ scrapedAt: '2026-11-07T00:00:00.000Z' }, [{ vtuber: 'A', character: null, stream: { platform: 'Unknown' }, sources: [], conflicts: [], role: 'Police', callSign: null }], {}, {}, 'CREATE TABLE channels (id TEXT);')
ok('sync deletes only the allowlist', JSON.stringify(sql.filter(s => s.startsWith('DELETE'))) === JSON.stringify([...SYNC_DELETES]))
ok('sync SQL does not mention the event log', !sql.join('\n').toLowerCase().includes('event'))

const cache = new Map()
globalThis.caches = { default: { match: async k => cache.get(k.url)?.clone() ?? null, put: async (k, r) => cache.set(k.url, r.clone()) } }
const ctx = { waitUntil: p => p }
const envOf = (state, status, boom = false) => ({
  AV: {
    get: async (key, type) => {
      if (boom) throw new Error('kv down')
      const v = key === EVENT_LOG_KEY ? state : key === EVENT_STATUS_KEY ? status : null
      if (v == null) return null
      return type === 'json' ? v : JSON.stringify(v)
    },
  },
})
const read = async (path, env) => { cache.clear(); return eventsApi(new Request('https://districtv.danirukun.com' + path), env, ctx) }

const emptyKv = await read('/api/events', envOf(null, null))
const emptyBody = await emptyKv.json()
ok('GET empty KV returns the seed and no success time', emptyKv.status === 200 && emptyKv.headers.get('cache-control') === 'no-store' && emptyBody.ok && emptyBody.lastSuccessAt == null && emptyBody.entries.length === 1 && emptyBody.entries[0].id === 'x:2118666175559106714' && emptyBody.timezone === 'UTC' && /roleplay/i.test(emptyBody.disclaimer) && !JSON.stringify(emptyBody).includes('up to date'))

const many = Array.from({ length: 25 }, (_, i) => {
  const n = String(2119000000000000000n + BigInt(i))
  const postedAt = `2026-11-0${i < 7 ? 7 : 6}T${String(i % 24).padStart(2, '0')}:00:00Z`
  const url = `https://x.com/ExampleUser/status/${n}`
  return {
    id: 'x:' + n,
    kind: 'rp',
    framing: 'roleplay',
    summary: 'Layout fixture ' + String(i).padStart(2, '0'),
    subjects: [{ vtuber: 'Example User', character: null, participantId: 'example-user' }],
    sources: [{ url, postedAt, author: 'ExampleUser' }],
    postedAt,
    eventAtPrecision: 'post',
    model: 'Grok',
    note: 'Post time only.',
    createdAt: postedAt,
    updatedAt: postedAt,
  }
})
const doc = { version: 1, revision: 3, lastSuccessAt: NOW, entries: many, rankOverrides: SEED.rankOverrides }
const page1 = await (await read('/api/events?limit=20', envOf(doc, { lastAttemptAt: NOW, lastStatus: 'ok', lastError: null, lastSuccessAt: NOW }))).json()
ok('first page is newest 20 and has a cursor', page1.page.total >= 25 && page1.entries.length === 20 && page1.page.nextCursor === page1.entries[19].id && page1.entries[0].postedAt >= page1.entries[19].postedAt)
const page2 = await (await read('/api/events?limit=20&cursor=' + encodeURIComponent(page1.page.nextCursor), envOf(doc, null))).json()
ok('second page continues without overlap', page2.entries.length >= 5 && !page2.entries.some(e => page1.entries.some(a => a.id === e.id)) && [...page1.entries, ...page2.entries].some(e => e.id === 'x:2118666175559106714'))
const badCursor = await read('/api/events?cursor=nope', envOf(doc, null))
ok('bad cursor is HTTP 400', badCursor.status === 400 && (await badCursor.json()).error === 'invalid_cursor')
ok('POST is HTTP 405', (await eventsApi(new Request('https://districtv.danirukun.com/api/events', { method: 'POST', body: '{}' }), envOf(null, null), ctx)).status === 405)
ok('KV failure is HTTP 503 without a success time', (await read('/api/events', envOf(null, null, true))).status === 503 && !JSON.stringify(await (await read('/api/events', envOf(null, null, true))).json()).includes(NOW))

const failedRead = await (await read('/api/events', envOf(first.state, failed.status))).json()
ok('failed status is visible and entries remain', failedRead.status.lastStatus === 'failed' && failedRead.status.lastSuccessAt === NOW && failedRead.entries.length === 1)

const degraded = await (await read('/api/events', envOf({ version: 99 }, { lastAttemptAt: '2026-11-07T16:00:00Z', lastStatus: 'failed', lastError: 'X search failed', lastSuccessAt: null }))).json()
ok('unreadable document falls back to the seed', degraded.degraded === true && degraded.lastSuccessAt == null && degraded.entries[0].id === 'x:2118666175559106714' && degraded.status.lastStatus === 'failed')

const built = fs.readFileSync('scripts/build-worker.mjs', 'utf8')
ok('worker bundle serves GET /api/events and merges ranks', built.includes('"/api/events"') && built.includes('eventsApi') && built.includes('applyRankOverrides') && built.includes('rankOverridesOf'))
ok('worker source has no event write route', !fs.readFileSync('worker/events-api.js', 'utf8').includes('PUT') && !fs.readFileSync('worker/events-api.js', 'utf8').includes('api.x.com'))

const execute = fs.readFileSync('scripts/event-log-publish-execute.js', 'utf8')
const generated = buildExecuteSource(fs.readFileSync('worker/event-log-core.js', 'utf8'))
ok('publish script matches the generator', execute === generated)
ok('publish script targets the KV namespace and not X', execute.includes(KV_NAMESPACE_ID) && execute.includes('event-log:v1') && execute.includes('runPublish') && !execute.includes('api.x.com') && !execute.includes('TWITTER'))
let parsed = true, parseError = ''
try { new vm.Script(generated) } catch (e) { parsed = false; parseError = e.message }
ok('publish script parses with no export keyword', parsed && !/^export\b/m.test(generated), parseError)
let refused = false
try { assertEventLogBundle('old worker with no event route') } catch { refused = true }
ok('deploy refuses a bundle without the event log', refused)
let accepted = true
try { assertEventLogBundle('"/api/events" eventsApi applyRankOverrides') } catch { accepted = false }
ok('deploy accepts a bundle with the event log', accepted)
const runnable = generated.replace('const command = null', 'const command = ' + JSON.stringify({ op: 'check', checkedAt: '2026-11-07T13:00:00Z', entries: [], rankUpdates: [] }))
const store = new Map()
const cloudflare = { request: async ({ method, path, body }) => { if (method === 'GET') { if (!store.has(path)) throw new Error('GET 404 ' + path); return store.get(path) } store.set(path, body); return { success: true } } }
const published = parsed ? await new Function('cloudflare', 'accountId', 'return (' + runnable + ')')(cloudflare, 'account-test')() : null
ok('mock publish of an empty check stores the seed', published?.ok === true && published.entries === 1 && published.lastSuccessAt === '2026-11-07T13:00:00Z' && published.writeState === true && store.size === 2, published)

const page = paginateEntries([{ id: 'b', postedAt: '2026-11-07T00:00:00Z' }, { id: 'a', postedAt: '2026-11-06T00:00:00Z' }], '1', '')
ok('paginate helper returns the newest entry', page.entries[0].id === 'b' && page.nextCursor === 'b')

if (fail) { console.error(fail + ' failed'); process.exit(1) }
console.log('event log tests passed')
