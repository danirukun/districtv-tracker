// Unit tests for worker/streams.js + the live poll hook, on an in-memory SQLite (sql.js) standing in for D1.
// node scripts/streams-test.mjs
import fs from 'node:fs'; import initSqlJs from 'sql.js'
const SQL = await initSqlJs(), db = new SQL.Database()
db.exec(fs.readFileSync('migrations/0003_streams.sql', 'utf8'))
db.exec("CREATE TABLE participants (id TEXT PRIMARY KEY, vtuber TEXT, character TEXT, group_name TEXT, avatar TEXT); CREATE TABLE channels (participant_id TEXT, platform TEXT, channel_id TEXT, via TEXT)")
db.exec("INSERT INTO participants VALUES ('lan','Lan Philia','Juni Su','Aegis-Link','/avatars/lan.webp'),('aki','Akira','Kiichan','Indie',NULL); INSERT INTO channels VALUES ('lan','YouTube','UClan',''),('aki','YouTube','UCaki','')")
const stmt = (sql, args = []) => ({ bind: (...a) => stmt(sql, a), sql, args,
  all: async () => { const s = db.prepare(sql); s.bind(args.map(x => x === undefined ? null : x)); const results = []; while (s.step()) results.push(s.getAsObject()); s.free(); return { results } },
  run: async () => { db.run(sql, args); return {} } })
const kv = new Map(), env = { HOLODEX_API_KEY: 'test', DB: { prepare: s => stmt(s), batch: async l => { for (const x of l) db.run(x.sql, x.args.map(v => v === undefined ? null : v)); return [] } }, AV: { get: async (k, t) => kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, put: async (k, v) => kv.set(k, v) } }
const cache = new Map(); globalThis.caches = { default: { match: async k => cache.get(k.url)?.clone(), put: async (k, r) => cache.set(k.url, r) } }
let LIVE = [], VIDEOS = {}
globalThis.fetch = async u => { u = String(u)
  if (u.includes('/users/live')) return new Response(JSON.stringify(LIVE))
  const m = u.match(/channel_id=(\w+)/); return new Response(JSON.stringify(VIDEOS[m[1]] ?? [])) }
const src = fs.readFileSync('worker/live.js', 'utf8') + '\n' + fs.readFileSync('worker/streams.js', 'utf8') + '\nexport { pollLive, reconcileStreams, streamsApi }'
fs.mkdirSync('.tmp', { recursive: true }); fs.writeFileSync('.tmp/streams-under-test.mjs', src)
const { pollLive, reconcileStreams, streamsApi } = await import('../.tmp/streams-under-test.mjs?' + Date.now())
let fail = 0; const ok = (l, c, x = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x ? '  ' + JSON.stringify(x) : ''}`) }
const row = id => { const s = db.prepare('SELECT * FROM streams WHERE video_id=?'); s.bind([id]); const r = s.step() ? s.getAsObject() : null; s.free(); return r }
const lv = (id, ch, viewers, status = 'live') => ({ id, status, title: 'T ' + id, channel: { id: ch }, live_viewers: viewers, start_actual: '2026-11-04T00:00:00.000Z' })

LIVE = [lv('v1', 'UClan', 100), lv('u1', 'UCaki', 0, 'upcoming')]; await pollLive(env)
ok('poll: live stream recorded', row('v1')?.status === 'live' && row('v1').participant_id === 'lan', row('v1'))
ok('poll: upcoming not recorded', !row('u1'))
LIVE = [lv('v1', 'UClan', 300)]; await pollLive(env); LIVE = [lv('v1', 'UClan', 50)]; await pollLive(env)
ok('poll: peak viewers is the max seen', row('v1').peak_viewers === 300, row('v1').peak_viewers)
LIVE = []; await pollLive(env)
ok('poll: dropped off live list -> ended with end + duration', row('v1').status === 'ended' && !!row('v1').end_at && row('v1').duration_s > 0, row('v1'))
const before = row('v1')
globalThis.fetch = async () => new Response('down', { status: 503 }); LIVE = []; await pollLive(env)
ok('poll: provider failure does not end/alter streams', JSON.stringify(row('v1')) === JSON.stringify(before))
globalThis.fetch = async u => { u = String(u); if (u.includes('/users/live')) return new Response(JSON.stringify(LIVE)); const m = u.match(/channel_id=(\w+)/); return new Response(JSON.stringify(VIDEOS[m[1]] ?? [])) }

VIDEOS = { UClan: [{ id: 'v1', status: 'past', title: 'Day 1', start_actual: '2026-11-03T22:53:12.000Z', end_actual: '2026-11-04T07:59:37.000Z', duration: 32785 },
  { id: 'old', status: 'past', title: 'pre', start_actual: '2026-11-02T23:00:00.000Z', end_actual: '2026-11-03T03:00:00.000Z', duration: 14400 },
  { id: 'up', status: 'upcoming', title: 'soon', start_scheduled: '2026-11-05T00:00:00.000Z' }],
  UCaki: [{ id: 'v2', status: 'past', title: 'Aki', start_actual: '2026-11-04T01:00:00.000Z', end_actual: '2026-11-04T05:00:00.000Z', duration: 14400 }] }
await reconcileStreams(env)
ok('reconcile: fixes start/end to Holodex actuals', row('v1').start_at === '2026-11-03T22:53:12.000Z' && row('v1').end_at === '2026-11-04T07:59:37.000Z' && row('v1').duration_s === 32785, row('v1'))
ok('reconcile: keeps polled peak viewers', row('v1').peak_viewers === 300)
ok('reconcile: backfills unseen stream', row('v2')?.status === 'ended' && row('v2').participant_id === 'aki')
ok('reconcile: skips pre-event and upcoming', !row('old') && !row('up'))
ok('reconcile: cursor + status written', kv.get('streams:cursor') === '0' && JSON.parse(kv.get('streams:reconcile')).rows === 2, kv.get('streams:reconcile'))

const ctx = { waitUntil: p => p }
const r1 = await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T00:00:00Z&to=2026-11-04T02:00:00Z'), env, ctx), j1 = await r1.json()
ok('api: no-store for browsers', r1.headers.get('cache-control') === 'no-store', r1.headers.get('cache-control'))
ok('api: window overlap filter', j1.streams.map(s => s.id).sort().join() === 'v1,v2', j1.streams.map(s => s.id))
ok('api: joined participant fields', j1.streams.find(s => s.id === 'v1').vtuber === 'Lan Philia' && j1.streams[0].group !== undefined)
const r2 = await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T06:00:00Z&to=2026-11-04T07:00:00Z'), env, ctx), j2 = await r2.json()
ok('api: narrower window excludes', j2.streams.map(s => s.id).join() === 'v1', j2.streams.map(s => s.id))
const r3 = await streamsApi(new Request('https://x.test/api/streams?from=junk'), env, ctx), j3 = await r3.json()
ok('api: bad params fall back to event window', j3.from === '2026-11-03T23:00:00.000Z' && j3.to === '2026-11-15T08:00:00.000Z', [j3.from, j3.to])
console.log(fail ? `\n${fail} failed` : '\nall passed'); process.exit(fail ? 1 : 0)
