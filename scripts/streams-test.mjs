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
let LIVE = [], VIDEOS = {}, HDX_CH = {}
const hdxFetch = async u => { u = String(u)
  if (u.includes('/users/live')) return new Response(JSON.stringify(LIVE))
  if (u.includes('/api/v2/channels/')) { const id = u.split('/channels/')[1].split(/[?#]/)[0], st = HDX_CH[id] ?? 200; return new Response(st === 200 ? JSON.stringify({ id }) : '{}', { status: st }) }
  if (u.includes('/api/v2/videos/')) return new Response('no', { status: 404 })
  const m = u.match(/channel_id=([^&]+)/); return new Response(JSON.stringify(VIDEOS[m ? decodeURIComponent(m[1]) : ''] ?? [])) }
globalThis.fetch = hdxFetch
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
globalThis.fetch = hdxFetch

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
globalThis.fetch = async u => { u = String(u); if (u.includes('/users/live')) return new Response(JSON.stringify(LIVE)); if (u.includes('/api/v2/channels/')) { const id = u.split('/channels/')[1].split(/[?#]/)[0], st = HDX_CH[id] ?? 200; return new Response(st === 200 ? JSON.stringify({ id }) : '{}', { status: st }) }; const d = u.match(/\/videos\/(\w+)$/); if (d) return new Response(JSON.stringify({ id: d[1], title: 'T ' + d[1], description: DESC[d[1]] ?? '' })); const m = u.match(/channel_id=([^&]+)/); return new Response(JSON.stringify(VIDEOS[m ? decodeURIComponent(m[1]) : ''] ?? [])) }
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

// Helix archive backfill: one row per live stream id (tw:<stream_id>). VOD view_count is not a peak.
db.exec("INSERT INTO participants VALUES ('xiulan','Xiulan Long','Xilia Long-Sterling','Indie',NULL); INSERT INTO channels VALUES ('xiulan','Twitch','xiulanlong','')")
db.run("INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by) VALUES ('tw:318238325347','xiulan','Twitch','[VTUBER!] Day 2 at DistrictV!','https://www.twitch.tv/xiulanlong','2026-11-04T23:10:00Z','2026-11-05T04:00:00Z',17400,42,'ended','poll','2026-11-05T04:00:00Z',1,'title')")
const nId = id => { const s = db.prepare('SELECT count(*) n FROM streams WHERE video_id=?'); s.bind([id]); const n = s.step() ? s.getAsObject().n : null; s.free(); return n }
const DAY1 = { id: '2918840999', stream_id: '246801357900', user_id: '675644104', user_login: 'xiulanlong', title: '[VTUBER!] Want a fraction of my fortune? Day 1 at DistrictV!', created_at: '2026-11-03T23:06:11Z', url: 'https://www.twitch.tv/videos/2918840999', duration: '5h30m05s', view_count: 99999, type: 'archive' }
const DAY2 = { id: '2919881587', stream_id: '318238325347', user_id: '675644104', user_login: 'xiulanlong', title: '[VTUBER!] Day 2 at DistrictV!', created_at: '2026-11-04T23:00:00Z', url: 'https://www.twitch.tv/videos/2919881587', duration: '4h0m0s', view_count: 50, type: 'archive' }
const OTHER = { id: '3000000001', stream_id: '555', user_id: '675644104', title: 'Mario Kart with friends', created_at: '2026-11-04T12:00:00Z', url: 'https://www.twitch.tv/videos/3000000001', duration: '20m10s', view_count: 10, type: 'archive' }
const NOID = { id: '3000000002', stream_id: '', user_id: '675644104', title: 'DistrictV no stream id', created_at: '2026-11-04T08:00:00Z', url: 'https://www.twitch.tv/videos/3000000002', duration: '10m', view_count: 3, type: 'archive' }
const LIVEARCH = { id: '2919000001', stream_id: 'liveNow999', user_id: '675644104', user_login: 'xiulanlong', title: 'DistrictV still live', created_at: '2026-11-05T20:00:00Z', url: 'https://www.twitch.tv/videos/2919000001', duration: '30m', view_count: 80, type: 'archive' }
let VOD_STATUS = 200
const vodFetch = async (u, o) => {
  const url = String(u)
  if (url.includes('helix/users')) { const login = new URL(url).searchParams.get('login')?.toLowerCase(); const id = login === 'xiulanlong' ? '675644104' : 'U1'; return new Response(JSON.stringify({ data: [{ id, login }] })) }
  if (url.includes('helix/videos') && url.includes('type=archive') && url.includes('first=20')) { if (VOD_STATUS !== 200) return new Response('Bearer twitch-token-abcdef', { status: VOD_STATUS }); const uid = new URL(url).searchParams.get('user_id'); return new Response(JSON.stringify({ data: uid === '675644104' ? [DAY1, DAY2, OTHER, NOID, LIVEARCH] : [] })) }
  return twFetch(u, o)
}
globalThis.fetch = vodFetch; LIVE = []; TW = [tws('liveNow999', 'xiulanlong', 9, 'DistrictV still live')]; await pollLive(tenv)
ok('twitch archive: live watch link stays on the channel', row('tw:liveNow999')?.status === 'live' && row('tw:liveNow999')?.url === 'https://www.twitch.tv/xiulanlong' && row('tw:liveNow999')?.peak_viewers === 9, row('tw:liveNow999'))
const day1 = row('tw:246801357900'), dur1 = 5 * 3600 + 30 * 60 + 5
ok('twitch archive: Day 1 VOD inserted from created_at and duration', day1?.participant_id === 'xiulan' && day1?.url === DAY1.url && day1?.start_at === DAY1.created_at && day1?.duration_s === dur1 && day1?.end_at === new Date(Date.parse(DAY1.created_at) + dur1 * 1000).toISOString() && day1?.peak_viewers == null && day1?.status === 'ended' && day1?.is_districtv === 1 && day1?.title === DAY1.title, day1)
ok('twitch archive: view_count is not stored as peak viewers', day1?.peak_viewers !== 99999)
ok('twitch archive: Day 2 keeps the live stream id and does not add the VOD id', nId('tw:318238325347') === 1 && !row('tw:2919881587') && row('tw:318238325347')?.peak_viewers === 42 && row('tw:318238325347')?.start_at === '2026-11-04T23:10:00Z' && row('tw:318238325347')?.url === DAY2.url, row('tw:318238325347'))
ok('twitch archive: unrelated title and missing stream id are not stored', !row('tw:555') && !row('tw:3000000002') && !row('3000000001'))
const again = JSON.stringify(day1); TW = []; await pollLive(tenv)
ok('twitch archive: second pass does not duplicate or rewrite Day 1', nId('tw:246801357900') === 1 && JSON.stringify(row('tw:246801357900')) === again)
ok('twitch archive: VOD link replaces the channel link after the stream ends', row('tw:liveNow999')?.status === 'ended' && row('tw:liveNow999')?.url === LIVEARCH.url && row('tw:liveNow999')?.peak_viewers === 9, row('tw:liveNow999'))
const beforeArc = row('tw:246801357900'); VOD_STATUS = 429; await pollLive(tenv)
ok('twitch archive: Helix failure leaves the saved VOD in place', JSON.stringify(row('tw:246801357900')) === JSON.stringify(beforeArc) && !String(kv.get('tw:archive:err')).includes('twitch-token-abcdef'), kv.get('tw:archive:err'))

// YouTube channels Holodex does not carry (channel lookup 404). Holodex stays primary.
// Times and viewer counts come only from videos.list liveStreamingDetails — never from RSS publishedAt or statistics.viewCount.
const RIYO = 'UCiteZBimkFQFm7C152YVqCA', AIRI = 'UCDc807KfjvWuX7hxuCUYIdA'
const DV_TITLE = '【#DISTRICTV2 GTA】From Portland to Los Santos... | Stitch Needlepoint Day 01'
const START = '2026-11-04T00:02:11Z', END = '2026-11-04T06:49:02Z', PUBLISHED = '2026-11-04T14:38:37Z'
db.exec("INSERT INTO participants VALUES ('riyo','Otoharu Riyo (音晴リヨ)','Stitch Needlepoint','IRIAM US',NULL),('airi','Sakino Airi (咲乃愛莉)','Ayamu Miyao','ASTRALINE',NULL)")
db.exec(`INSERT INTO channels VALUES ('riyo','YouTube','${RIYO}','page'),('airi','YouTube','${AIRI}','search-exact')`)
const nOf = id => { const s = db.prepare('SELECT count(*) n FROM streams WHERE video_id=?'); s.bind([id]); const n = s.step() ? s.getAsObject().n : null; s.free(); return n }
HDX_CH = { [RIYO]: 404, [AIRI]: 200 }; let YT_MODE = 'ok', PLAY = [], AIRI_PLAY = [], YTVIDS = [], CALLS = []
const yenv = { ...env, YOUTUBE_API_KEY: 'super-secret-key' }
const plItem = (id, title, description = '') => ({ snippet: { title, description, publishedAt: PUBLISHED }, contentDetails: { videoId: id } })
const ytVid = (id, title, extra) => ({ id, snippet: { title, description: extra.description ?? '', liveBroadcastContent: extra.live ?? 'none', channelId: RIYO }, liveStreamingDetails: extra.details ?? {}, statistics: { viewCount: '99999' } })
globalThis.fetch = async (u, o) => {
  const url = String(u); CALLS.push({ url, key: o?.headers?.['X-goog-api-key'] ?? o?.headers?.get?.('X-goog-api-key') ?? null })
  if (url.includes('/users/live')) return new Response(JSON.stringify(LIVE))
  if (url.includes('/api/v2/channels/')) { const id = url.split('/channels/')[1].split(/[?#]/)[0], st = HDX_CH[id] ?? 200; return new Response(st === 200 ? JSON.stringify({ id }) : JSON.stringify({ error: 'missing' }), { status: st }) }
  if (url.includes('/api/v2/videos/')) return new Response(JSON.stringify({ description: '' }))
  if (url.includes('channel_id=')) { const m = url.match(/channel_id=([^&]+)/); return new Response(JSON.stringify(VIDEOS[decodeURIComponent(m[1])] ?? [])) }
  if (url.includes('googleapis.com/youtube/v3/')) {
    if (YT_MODE === 'throw') throw new Error('youtube timeout super-secret-key')
    if (YT_MODE === '429') return new Response(JSON.stringify({ error: { message: 'quota super-secret-key', errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 })
    if (url.includes('/channels?')) { const id = new URL(url).searchParams.get('id'); return new Response(JSON.stringify({ items: [{ id, contentDetails: { relatedPlaylists: { uploads: 'UU' + id.slice(2) } } }] })) }
    if (url.includes('/playlistItems?')) { if (new URL(url).searchParams.get('pageToken')) return new Response(JSON.stringify({ items: [] })); const pl = new URL(url).searchParams.get('playlistId'); const items = pl === 'UU' + AIRI.slice(2) ? AIRI_PLAY : pl === 'UU' + RIYO.slice(2) ? PLAY : []; return new Response(JSON.stringify({ items })) }
    if (url.includes('/videos?')) { const want = new Set((new URL(url).searchParams.get('id') ?? '').split(',').filter(Boolean)); return new Response(JSON.stringify({ items: YTVIDS.filter(v => want.has(v.id)) })) }
    return new Response('{}', { status: 404 })
  }
  return new Response('unmocked', { status: 599 })
}
const yCalls = () => CALLS.filter(c => c.url.includes('googleapis.com')).length
const chCalls = id => CALLS.filter(c => c.url.includes('/api/v2/channels/' + id)).length
LIVE = [lv('mix1', 'UClan', 7)]
PLAY = [plItem('Zenz4SXid1U', DV_TITLE, 'Day 1 archive'), plItem('luigiVid01', "【LUIGI'S MANSION】TRICK OR TREAT, GHOULS!"), plItem('nostartDV1', DV_TITLE)]
YTVIDS = [ytVid('Zenz4SXid1U', DV_TITLE, { live: 'live', details: { actualStartTime: START, concurrentViewers: '12' } }), ytVid('luigiVid01', "【LUIGI'S MANSION】TRICK OR TREAT, GHOULS!", { live: 'live', details: { actualStartTime: START, concurrentViewers: '500' } }), ytVid('nostartDV1', DV_TITLE, { live: 'none', details: {} })]
CALLS = []; await pollLive(yenv)
ok('yt: absent Holodex channel is polled, known channel is not', chCalls(RIYO) === 1 && chCalls(AIRI) === 1 && CALLS.some(c => c.url.includes('/channels?') && c.url.includes(RIYO)) && !CALLS.some(c => c.url.includes(AIRI) && c.url.includes('googleapis')), { riyo: chCalls(RIYO), airi: chCalls(AIRI) })
ok('yt: api key stays in the header', CALLS.filter(c => c.url.includes('googleapis')).length > 0 && CALLS.filter(c => c.url.includes('googleapis')).every(c => c.key === 'super-secret-key' && !c.url.includes('super-secret-key')))
ok('yt: live DistrictV uses actualStartTime, not publishedAt', row('Zenz4SXid1U')?.status === 'live' && row('Zenz4SXid1U').start_at === START && row('Zenz4SXid1U').participant_id === 'riyo' && row('Zenz4SXid1U').peak_viewers === 12, row('Zenz4SXid1U'))
ok('yt: missing actual start is not stored', !row('nostartDV1'))
ok('yt: Holodex live still recorded in the same poll', row('mix1')?.status === 'live' && row('mix1').participant_id === 'lan')
const snapR = JSON.parse(kv.get('live:v1')).people['Otoharu Riyo (音晴リヨ)']
ok('yt: live status shows the current broadcast, including a non-DistrictV title', snapR?.status === 'live' && snapR.url === 'https://www.youtube.com/watch?v=luigiVid01' && snapR.viewers === 500 && row('luigiVid01')?.status === 'live' && row('luigiVid01')?.is_districtv === 0, snapR)
const dvLive = await (await streamsApi(new Request('https://x.test/api/streams?from=2026-11-04T00:02:00Z&to=2026-11-04T00:30:00Z&dv=1&t=unrelated-live'), env, ctx)).json()
ok('yt: timeline dv=1 omits the unrelated live and keeps the DistrictV one', !dvLive.streams.some(s => s.id === 'luigiVid01') && dvLive.streams.some(s => s.id === 'Zenz4SXid1U' && s.is_districtv), dvLive.streams.map(s => [s.id, s.is_districtv]))
CALLS = []; YTVIDS = [ytVid('Zenz4SXid1U', DV_TITLE, { live: 'live', details: { actualStartTime: START, concurrentViewers: '40' } })]; await pollLive(yenv)
ok('yt: lifecycle stays one row and keeps the higher concurrent viewer count', nOf('Zenz4SXid1U') === 1 && row('Zenz4SXid1U')?.peak_viewers === 40 && row('Zenz4SXid1U')?.status === 'live' && chCalls(RIYO) === 0, { n: nOf('Zenz4SXid1U'), peak: row('Zenz4SXid1U')?.peak_viewers, ch: chCalls(RIYO) })
CALLS = []; YTVIDS = [ytVid('Zenz4SXid1U', DV_TITLE, { live: 'none', details: { actualStartTime: START, actualEndTime: END } })]; LIVE = []; await pollLive(yenv)
const ended = row('Zenz4SXid1U'), dur = Math.round((Date.parse(END) - Date.parse(START)) / 1000)
ok('yt: ended stream uses API end, keeps peak, ignores viewCount', nOf('Zenz4SXid1U') === 1 && ended?.status === 'ended' && ended?.end_at === END && ended?.start_at === START && ended?.duration_s === dur && ended?.peak_viewers === 40 && ended?.is_districtv === 1, ended)
ok('yt: ended stream leaves the live snapshot', !JSON.parse(kv.get('live:v1')).people['Otoharu Riyo (音晴リヨ)'])
// Failure must not end the fallback live, and must still end a Holodex stream that dropped off.
PLAY = [plItem('day02live1', '【#DISTRICTV2】Day 2')]; YTVIDS = [ytVid('day02live1', '【#DISTRICTV2】Day 2', { live: 'live', details: { actualStartTime: '2026-11-05T01:00:00Z', concurrentViewers: '3' } })]; LIVE = [lv('mix1', 'UClan', 7)]; YT_MODE = 'ok'; await pollLive(yenv)
ok('yt: second DistrictV live recorded once', row('day02live1')?.status === 'live' && nOf('day02live1') === 1)
const beforeFail = row('day02live1'); YT_MODE = '429'; LIVE = []; CALLS = []; await pollLive(yenv)
ok('yt: quota failure does not end fallback live or rewrite it', row('day02live1')?.status === 'live' && row('day02live1')?.end_at == null && JSON.stringify(row('day02live1')) === JSON.stringify(beforeFail), row('day02live1'))
ok('yt: quota failure still ends a Holodex stream that went offline', row('mix1').status === 'ended' && !!row('mix1').end_at)
ok('yt: quota error is stored without the api key', kv.get('yt:err') && !kv.get('yt:err').includes('super-secret-key'), kv.get('yt:err'))
const callsAt429 = yCalls(); CALLS = []; await pollLive(yenv)
ok('yt: cooldown does not send another YouTube request', yCalls() === 0 && row('day02live1')?.status === 'live', callsAt429)
{ const raw = kv.get('yt:fallback:v1'); if (raw) { const s = JSON.parse(raw); s.cooldownUntil = 0; kv.set('yt:fallback:v1', JSON.stringify(s)) } }
YT_MODE = 'throw'; await pollLive(yenv)
ok('yt: timeout does not end the fallback live', row('day02live1')?.status === 'live' && row('day02live1')?.end_at == null && !String(kv.get('yt:err')).includes('super-secret-key') && /timeout/i.test(String(kv.get('yt:err'))))
{ const raw = kv.get('yt:fallback:v1'); if (raw) { const s = JSON.parse(raw); s.cooldownUntil = 0; kv.set('yt:fallback:v1', JSON.stringify(s)) } }
const noKey = { ...env }; YT_MODE = 'ok'; CALLS = []; await pollLive(noKey)
ok('yt: missing api key skips YouTube and does not end the open live', yCalls() === 0 && row('day02live1')?.status === 'live' && row('day02live1')?.end_at == null, row('day02live1'))
// Holodex 503 is not "absent", and a known channel (200 + empty list) never reaches YouTube.
YT_MODE = 'ok'; HDX_CH[RIYO] = 503; VIDEOS = { ...VIDEOS, [RIYO]: [], [AIRI]: [] }; kv.set('streams:cursor', '0'); CALLS = []; await reconcileStreams(yenv)
ok('yt: Holodex channel error does not drop the live fallback stream', row('day02live1').status === 'live' && row('day02live1').end_at == null)
HDX_CH[RIYO] = 404; HDX_CH[AIRI] = 200
PLAY = [plItem('pastonly01', DV_TITLE)]; AIRI_PLAY = [plItem('airiDay01', '【#DistrictV2】Cat Cafe Maid Day 1')]
YTVIDS = [ytVid('airiDay01', '【#DistrictV2】Cat Cafe Maid Day 1', { live: 'live', details: { actualStartTime: '2026-11-04T02:00:00Z', concurrentViewers: '8' } }), ytVid('pastonly01', DV_TITLE, { live: 'none', details: { actualStartTime: '2026-11-04T00:02:11Z', actualEndTime: END } })]
CALLS = []; kv.set('streams:cursor', '0'); await reconcileStreams(yenv)
ok('yt: reconcile backfills an ended DistrictV VOD with API times', row('pastonly01')?.status === 'ended' && row('pastonly01').start_at === '2026-11-04T00:02:11Z' && row('pastonly01').end_at === END && row('pastonly01').participant_id === 'riyo' && nOf('pastonly01') === 1, row('pastonly01'))
ok('yt: known Holodex channel is not backfilled from YouTube', !row('airiDay01') && !CALLS.some(c => c.url.includes(AIRI) && c.url.includes('googleapis')))
// Same video id from Holodex replaces YouTube times and stays one row. A later YouTube poll must not overwrite it.
VIDEOS[RIYO] = [{ id: 'pastonly01', status: 'past', title: DV_TITLE, description: 'from holodex', start_actual: '2026-11-04T00:02:00.000Z', end_actual: '2026-11-04T06:50:00.000Z', duration: 24480 }]
kv.set('streams:cursor', '0'); await reconcileStreams(yenv)
ok('yt: Holodex reconcile wins for the same video id', nOf('pastonly01') === 1 && row('pastonly01').start_at === '2026-11-04T00:02:00.000Z' && row('pastonly01').end_at === '2026-11-04T06:50:00.000Z' && row('pastonly01').duration_s === 24480, row('pastonly01'))
PLAY = [plItem('pastonly01', DV_TITLE)]; YTVIDS = [ytVid('pastonly01', DV_TITLE, { live: 'none', details: { actualStartTime: START, actualEndTime: END } })]; YT_MODE = 'ok'; await pollLive(yenv)
ok('yt: later YouTube poll does not overwrite Holodex times', row('pastonly01')?.end_at === '2026-11-04T06:50:00.000Z' && row('pastonly01')?.start_at === '2026-11-04T00:02:00.000Z' && nOf('pastonly01') === 1, row('pastonly01'))
db.run("INSERT INTO participants VALUES ('roro','RORO','Ro Signal','Indie','/avatars/roro.webp')")
db.run("INSERT INTO streams (video_id,participant_id,platform,title,url,start_at,end_at,duration_s,peak_viewers,status,source,updated_at,is_districtv,dv_matched_by) VALUES ('tw:kokoro','hirano-kokoro','Twitch','RO SIGNAL | DistrictV2','https://www.twitch.tv/videos/2921572958','2026-11-06T23:15:18Z','2026-11-07T01:15:14Z',7196,NULL,'ended','poll','2026-11-07T01:15:14Z',1,'title')")
const kokoro = await (await streamsApi(new Request('https://x.test/api/streams?from=2026-11-06T20:00:00Z&to=2026-11-07T02:00:00Z&dv=1&t=kokoro'), env, ctx)).json()
const lane = kokoro.streams.find(s => s.id === 'tw:kokoro')
ok('kokoro: legacy stream pid joins the live RORO row', lane?.vtuber === 'RORO' && lane?.character === 'Ro Signal' && lane?.avatar === '/avatars/roro.webp' && lane?.pid === 'hirano-kokoro', lane)
console.log(fail ? `\n${fail} failed` : '\nall passed'); process.exit(fail ? 1 : 0)
