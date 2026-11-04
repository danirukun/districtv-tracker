// Resolves Twitch logins for cast members from scraped data (stream/altStream URLs, "<login> - Twitch" labels, any twitch.tv link)
// and verifies each against Helix /users (app token via client credentials). Writes scripts/data/twitch-channels.json.
// Needs TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in env (never printed).
import fs from 'node:fs'
const { TWITCH_CLIENT_ID: CID, TWITCH_CLIENT_SECRET: SEC } = process.env
if (!CID || !SEC) { console.error('TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET not set'); process.exit(1) }
const { participants } = JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8'))
const slug = s => s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'p'
const RE = /twitch\.tv\/(?!videos\b|directory\b|search\b)([A-Za-z0-9_]{3,25})/gi
const seen = new Set(), cand = {}
for (const p of participants) {
  let id = p.avatar?.match(/\/avatars\/(.+)\.webp/)?.[1] ?? slug(p.vtuber); while (seen.has(id)) id += '-2'; seen.add(id)
  const prim = [p.stream?.url, p.altStream?.url].filter(Boolean).join(' '), rest = JSON.stringify(p)
  let m = [...prim.matchAll(RE)].map(x => [x[1], 'stream-url'])
  if (!m.length && p.stream?.platform === 'Twitch' && /^([A-Za-z0-9_]{3,25}) - Twitch$/.test(p.stream.label ?? '')) m = [[p.stream.label.split(' ')[0], 'stream-label']]
  if (!m.length && /^([A-Za-z0-9_]{3,25}) - Twitch$/.test(p.x ?? '')) m = [[p.x.split(' ')[0], 'sheet-label']]
  if (!m.length) m = [...rest.matchAll(RE)].map(x => [x[1], 'profile-link'])
  if (m.length) cand[id] = { login: m[0][0].toLowerCase(), via: m[0][1], vtuber: p.vtuber }
}
const tok = (await (await fetch(`https://id.twitch.tv/oauth2/token?client_id=${CID}&client_secret=${SEC}&grant_type=client_credentials`, { method: 'POST' })).json()).access_token
if (!tok) { console.error('token request failed'); process.exit(1) }
const logins = [...new Set(Object.values(cand).map(c => c.login))], users = {}
for (let i = 0; i < logins.length; i += 100) {
  const r = await fetch('https://api.twitch.tv/helix/users?' + logins.slice(i, i + 100).map(l => 'login=' + encodeURIComponent(l)).join('&'), { headers: { 'Client-Id': CID, authorization: 'Bearer ' + tok } })
  if (!r.ok) { console.error('helix', r.status); process.exit(1) }
  for (const u of (await r.json()).data) users[u.login] = u
}
const channels = {}, missing = []
for (const [id, c] of Object.entries(cand).sort()) { const u = users[c.login]; if (u) channels[id] = { login: u.login, userId: u.id, displayName: u.display_name, via: c.via }; else missing.push(`${c.vtuber}: ${c.login}`) }
fs.writeFileSync('scripts/data/twitch-channels.json', JSON.stringify({ resolvedAt: new Date().toISOString(), channels, unresolved: missing }, null, 1) + '\n')
console.log(`candidates ${Object.keys(cand).length}, verified ${Object.keys(channels).length}, unresolved ${missing.length}`); missing.forEach(x => console.log('  unresolved', x))
