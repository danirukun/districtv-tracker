// Live Helix check from the box: runs the Worker's Twitch provider (worker/live.js) against the real API with
// TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET from env and the logins in scripts/data/twitch-channels.json. Prints who is live.
import fs from 'node:fs'
const ch = JSON.parse(fs.readFileSync('scripts/data/twitch-channels.json', 'utf8')).channels
fs.mkdirSync('.tmp', { recursive: true }); fs.writeFileSync('.tmp/live-under-check.mjs', fs.readFileSync('worker/live.js', 'utf8') + '\nexport { PROVIDERS }')
const { PROVIDERS } = await import('../.tmp/live-under-check.mjs?' + Date.now())
const kv = new Map(), env = { TWITCH_CLIENT_ID: process.env.TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET: process.env.TWITCH_CLIENT_SECRET, AV: { get: async (k, t) => kv.has(k) ? (t === 'json' ? JSON.parse(kv.get(k)) : kv.get(k)) : null, put: async (k, v) => kv.set(k, v) } }
const rows = Object.entries(ch).map(([pid, c]) => ({ platform: 'Twitch', channel_id: c.login, participant_id: pid, vtuber: pid })), seen = []
const out = await PROVIDERS.Twitch(rows, env, seen)
console.log(`logins ${rows.length}, live ${Object.keys(out).length}, token cached ${kv.has('twitch:token')}`)
for (const s of seen) console.log(' ', s.pid, s.viewers, 'tags:', (s.tags ?? []).join(','), '|', String(s.title).slice(0, 70))
