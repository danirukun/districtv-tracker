// Upserts src/data/districtv.json (output of `npm run scrape && npm run avatars`) into D1 `districtv`.
// Writes dist-db/sync.sql. If CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID are set it also runs it via the D1 query API;
// otherwise run dist-db/sync.sql through the Cloudflare connector (POST /accounts/{id}/d1/database/{DB}/query).
import fs from 'node:fs'
export const DB = 'bec7d518-8bd3-4ed8-b9a1-a05f968366df'
// Event log KV keys (event-log:v1, event-log:status) are not part of this sync.
export const SYNC_DELETES = ['DELETE FROM channels;', 'DELETE FROM hashtags;', 'DELETE FROM participants;']
const q = v => v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`
const j = v => v == null ? 'NULL' : q(JSON.stringify(v))
const slug = s => s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'p'
export function buildSyncSql(meta, participants, yt, tw, channelMigrationSql) {
  const seen = new Set(), out = [channelMigrationSql.replace(/--[^\n]*/g, '').replace(/\s+/g, ' ').trim(), ...SYNC_DELETES]
  for (const p of participants) {
  let id = p.avatar?.match(/\/avatars\/(.+)\.webp/)?.[1] ?? slug(p.vtuber); while (seen.has(id)) id += '-2'; seen.add(id)
  const prov = Object.fromEntries(['groupSource', 'roleSource', 'characterSource'].filter(k => k in p).map(k => [k, p[k]]))
  out.push(`INSERT INTO participants (id,vtuber,character,x,group_name,role,call_sign,reference,staff,avatar,id_tweet,stream,alt_stream,platforms,avatar_source,sources,conflicts,provenance,has_tags) VALUES (${[q(id), q(p.vtuber), q(p.character), q(p.x), q(p.group), q(p.role), q(p.callSign), q(p.reference), q(p.staff), q(p.avatar), q(p.idTweet), j(p.stream), j(p.altStream), j(p.platforms), j(p.avatarSource), j(p.sources), j(p.conflicts), Object.keys(prov).length ? j(prov) : 'NULL', p.tags ? 1 : 0].join(',')});`)
  if (yt[id]) out.push(`INSERT INTO channels VALUES (${q(id)},'YouTube',${q(yt[id].channelId)},${q(yt[id].via)});`)
  if (tw[id]) out.push(`INSERT INTO channels VALUES (${q(id)},'Twitch',${q(tw[id].login)},${q(tw[id].via)});`)
  for (const [kind, tags] of Object.entries(p.tags ?? {})) tags.forEach((t, i) => out.push(`INSERT INTO hashtags VALUES (${q(id)},${q(kind)},${q(t)},${i});`))
  }
  out.push(`INSERT OR REPLACE INTO meta VALUES ('meta',${j(meta)});`, `INSERT OR REPLACE INTO meta VALUES ('version',${q(new Date().toISOString())});`)
  return out
}
if (process.argv[1]?.endsWith('db-sync.mjs')) {
const { meta, participants } = JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8'))
const yt = fs.existsSync('scripts/data/youtube-channels.json') ? JSON.parse(fs.readFileSync('scripts/data/youtube-channels.json', 'utf8')).channels : {}
const tw = fs.existsSync('scripts/data/twitch-channels.json') ? JSON.parse(fs.readFileSync('scripts/data/twitch-channels.json', 'utf8')).channels : {}
const out = buildSyncSql(meta, participants, yt, tw, fs.readFileSync('migrations/0002_channels.sql', 'utf8'))
fs.mkdirSync('dist-db', { recursive: true }); fs.writeFileSync('dist-db/sync.sql', out.join('\n') + '\n')
console.log(`dist-db/sync.sql: ${participants.length} participants, ${out.length} statements`)
const { CLOUDFLARE_API_TOKEN: T, CLOUDFLARE_ACCOUNT_ID: A } = process.env
if (T && A) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${A}/d1/database/${DB}/query`, { method: 'POST', headers: { authorization: `Bearer ${T}`, 'content-type': 'application/json' }, body: JSON.stringify({ sql: out.join('\n') }) })
  const b = await r.json(); if (!b.success) { console.error(b.errors); process.exit(1) } console.log('synced to D1')
}
}
