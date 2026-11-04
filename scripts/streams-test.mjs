// Unit tests for worker/streams.js + the live poll hook, on an in-memory SQLite (sql.js) standing in for D1.
// node scripts/streams-test.mjs
import fs from 'node:fs'; import initSqlJs from 'sql.js'
const SQL = await initSqlJs(), db = new SQL.Database()
db.exec(fs.readFileSync('migrations/0003_streams.sql', 'utf8')); db.exec(fs.readFileSync('migrations/0004_streams_districtv.sql', 'utf8'))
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
const src = fs.readFileSync('worker/live.js', 'utf8') + '\n' + fs.readFileSync('worker/streams.js', 'utf8') + '\nexport { pollLive, reconcileStreams, streamsApi, isDistrictV }'
fs.mkdirSync('.tmp', { recursive: true }); fs.writeFileSync('.tmp/streams-under-test.mjs', src)
const { pollLive, reconcileStreams, streamsApi, isDistrictV } = await import('../.tmp/streams-under-test.mjs?' + Date.now())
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
// DistrictV flag, on real title shapes
const yes = ['【#DistrictV2】Kurai Muu in Los Santos!', '【 GTA V RP: #DISTRICTV2 】DAY 1', '【DISTRICT V2】H-Hello, Los Santos!', '【DISTRICT V】 Tucker Lightsout', '(GTAV: District V2) can i uphold justice', '【DAY 1】 DistrictV2 - The Story', 'District V 2 day 3', '【ディストリクトV】初日', '【ディストリクトＶ２】', 'GTA #dv2 day 2']
const no = ['【スプラトゥーン3】初顔合わせ', 'NEW Mascot HORROR Game!!【Giggleland】', '【DEADLOCK】idk when season ends', 'districts of london walk', 'DVD night']
ok('dv: matches DistrictV variants', yes.every(isDistrictV), yes.filter(x => !isDistrictV(x)))
ok('dv: rejects other titles', !no.some(isDistrictV), no.filter(isDistrictV))
VIDEOS = { UCaki: [{ id: 'v3', status: 'past', title: '【スプラトゥーン3】off-server', start_actual: '2026-11-04T10:00:00.000Z', end_actual: '2026-11-04T11:00:00.000Z', duration: 3600 }] }; kv.set('streams:cursor', '0'); await reconcileStreams(env)
db.run("UPDATE streams SET title='【#DistrictV2】Day 1' WHERE video_id='v1'")
const r4 = await (await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T00:00:00Z&to=2026-11-04T12:00:00Z'), env, ctx)).json()
ok('dv: is_districtv set per stream', r4.streams.find(s => s.id === 'v1')?.is_districtv === true && r4.streams.find(s => s.id === 'v3')?.is_districtv === false, r4.streams.map(s => [s.id, s.is_districtv]))
const r5 = await (await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T00:00:00Z&to=2026-11-04T12:00:00Z&dv=1'), env, ctx)).json()
ok('dv: dv=1 returns only DistrictV streams (separate cache entry)', r5.dv === true && r5.streams.length > 0 && r5.streams.every(s => s.is_districtv), r5.streams.map(s => s.id))
// DistrictV via description (per-platform matcher, stored as dv_matched_by)
const DESC = { d1: 'Playing GTA RP on #DistrictV2 tonight', d2: 'Splatoon with friends' }
globalThis.fetch = async u => { u = String(u); if (u.includes('/users/live')) return new Response(JSON.stringify(LIVE)); const d = u.match(/\/videos\/(\w+)$/); if (d) return new Response(JSON.stringify({ id: d[1], title: 'T ' + d[1], description: DESC[d[1]] ?? '' })); const m = u.match(/channel_id=(\w+)/); return new Response(JSON.stringify(VIDEOS[m[1]] ?? [])) }
LIVE = [lv('d1', 'UClan', 10), lv('d2', 'UCaki', 10)]; await pollLive(env)
ok('desc: poll fetches description, match stored as description', row('d1').dv_matched_by === 'description' && row('d1').is_districtv === 1, row('d1'))
ok('desc: no match in title or description -> none', row('d2').dv_matched_by === 'none' && row('d2').is_districtv === 0, row('d2'))
LIVE = [{ ...lv('t1', 'UClan', 10), title: '【DISTRICT V2】day 2' }]; await pollLive(env)
ok('desc: title match stored as title', row('t1').dv_matched_by === 'title' && row('t1').is_districtv === 1, row('t1'))
VIDEOS = { UClan: [{ id: 'r1', status: 'past', title: 'Chill stream', description: 'GTA V RP — District V 2 server', start_actual: '2026-11-04T12:00:00.000Z', end_actual: '2026-11-04T13:00:00.000Z', duration: 3600 },
  { id: 'r2', status: 'past', title: 'Chill stream', description: 'Minecraft', start_actual: '2026-11-04T12:00:00.000Z', end_actual: '2026-11-04T13:00:00.000Z', duration: 3600 }] }; kv.set('streams:cursor', '0'); await reconcileStreams(env)
ok('desc: reconcile matches description from Holodex list', row('r1').dv_matched_by === 'description' && row('r2').dv_matched_by === 'none', [row('r1').dv_matched_by, row('r2').dv_matched_by])
const r6 = await (await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T11:30:00Z&to=2026-11-04T14:00:00Z&dv=1'), env, ctx)).json()
ok('desc: api dv=1 includes description matches with matched_by', r6.streams.some(s => s.id === 'r1' && s.matched_by === 'description') && !r6.streams.some(s => s.id === 'r2'), r6.streams.map(s => [s.id, s.matched_by]))
// ---- Twitch (Helix) ----
db.exec("INSERT INTO participants VALUES ('tw','Twitchy','Rook','Indie',NULL); INSERT INTO channels VALUES ('tw','Twitch','TwitchyVT',''),('lan','Twitch','lanphilia','')")
let TW = [], TOK = 0, ARCH = []; const ytFetch = globalThis.fetch
const twFetch = async (u, o) => { u = String(u)
  if (u.includes('id.twitch.tv/oauth2/token')) { TOK++; return new Response(JSON.stringify({ access_token: 'tok' + TOK, expires_in: 5000000 })) }
  if (u.includes('api.twitch.tv/helix/streams')) { const want = [...new URL(u).searchParams.getAll('user_login')]; return new Response(JSON.stringify({ data: TW.filter(x => want.includes(x.user_login.toLowerCase())) })) }
  if (u.includes('helix/users')) return new Response(JSON.stringify({ data: [{ id: 'U1', login: 'twitchyvt' }] }))
  if (u.includes('helix/videos')) return new Response(JSON.stringify({ data: ARCH }))
  return ytFetch(u, o) }
const tws = (id, login, viewers, title = 'Just chatting', tags = []) => ({ id, user_id: 'U1', user_login: login, type: 'live', title, viewer_count: viewers, started_at: '2026-11-04T15:00:00Z', tags })
globalThis.fetch = twFetch; LIVE = []; TW = [tws('901', 'TwitchyVT', 40)]
const noKeys = { ...env }; await pollLive(noKeys)
ok('twitch: no secrets -> provider skipped, no error', !row('tw:901') && JSON.parse(kv.get('live:v1')).skipped.includes('Twitch') && !JSON.parse(kv.get('live:v1')).errors.Twitch, JSON.parse(kv.get('live:v1')))
const tenv = { ...env, TWITCH_CLIENT_ID: 'cid', TWITCH_CLIENT_SECRET: 'sec' }
await pollLive(tenv); const snap = JSON.parse(kv.get('live:v1'))
ok('twitch: live entry in snapshot links twitch.tv/login', snap.people.Twitchy?.platform === 'Twitch' && snap.people.Twitchy.url === 'https://www.twitch.tv/TwitchyVT' && snap.people.Twitchy.viewers === 40, snap.people.Twitchy)
ok('twitch: stream recorded with started_at', row('tw:901')?.platform === 'Twitch' && row('tw:901').start_at === '2026-11-04T15:00:00Z' && row('tw:901').status === 'live', row('tw:901'))
ok('twitch: no DV in title or tags -> none', row('tw:901').dv_matched_by === 'none' && row('tw:901').is_districtv === 0)
await pollLive(tenv); ok('twitch: token cached in KV (one token request)', TOK === 1 && !!kv.get('twitch:token'), TOK)
TW = [tws('901', 'TwitchyVT', 90, 'Just chatting', ['English', 'districtv2'])]; await pollLive(tenv)
ok('twitch: tag match (case-insensitive) -> tags', row('tw:901').dv_matched_by === 'tags' && row('tw:901').is_districtv === 1, row('tw:901'))
ok('twitch: peak viewers max', row('tw:901').peak_viewers === 90)
TW = [tws('902', 'TwitchyVT', 5, '【#DistrictV2】day 2')]; await pollLive(tenv)
ok('twitch: title match -> title', row('tw:902').dv_matched_by === 'title')
ok('twitch: dropped stream ended', row('tw:901').status === 'ended' && !!row('tw:901').end_at)
LIVE = [lv('both', 'UClan', 500)]; TW = [tws('903', 'lanphilia', 20), tws('902', 'TwitchyVT', 5, '【#DistrictV2】day 2')]; await pollLive(tenv); const s2 = JSON.parse(kv.get('live:v1')).people['Lan Philia']
ok('twitch: live on both -> one entry (more viewers), other under also', s2.platform === 'YouTube' && s2.also?.[0]?.platform === 'Twitch' && s2.also[0].url === 'https://www.twitch.tv/lanphilia', s2)
LIVE = [lv('both', 'UClan', 5)]; TW = [tws('903', 'lanphilia', 20), tws('902', 'TwitchyVT', 5, '【#DistrictV2】day 2')]; await pollLive(tenv); const s3 = JSON.parse(kv.get('live:v1')).people['Lan Philia']
ok('twitch: dedupe picks Twitch when it has more viewers', s3.platform === 'Twitch' && s3.also?.[0]?.platform === 'YouTube', s3)
const before2 = row('tw:902'); globalThis.fetch = async u => String(u).includes('twitch') ? new Response('down', { status: 503 }) : twFetch(u)
LIVE = []; TW = []; await pollLive(tenv)
ok('twitch: helix failure does not end Twitch streams', row('tw:902').status === 'live' && JSON.parse(kv.get('live:v1')).errors.Twitch, JSON.parse(kv.get('live:v1')).errors)
globalThis.fetch = twFetch; ARCH = [{ id: 'V777', stream_id: '902', url: 'https://www.twitch.tv/videos/V777' }]; await pollLive(tenv)
ok('twitch: ended stream gets VOD url', row('tw:902').status === 'ended' && row('tw:902').url === 'https://www.twitch.tv/videos/V777', row('tw:902'))
const r7 = await (await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T14:00:00Z&to=2026-11-04T23:00:00Z&dv=1&t=tw'), env, ctx)).json()
ok('twitch: api dv=1 includes tag + title matches', ['tw:901', 'tw:902'].every(i => r7.streams.some(s => s.id === i && s.platform === 'Twitch')), r7.streams.map(s => [s.id, s.matched_by]))
console.log(fail ? `\n${fail} failed` : '\nall passed'); process.exit(fail ? 1 : 0)
