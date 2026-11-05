// Resolves YouTube UC… channel IDs for every participant with a YouTube stream.
// URL/handle entries: read channelId from the channel page. Title-only entries: YouTube channel search,
// accepted only when a result's channel title matches the label exactly (case/space-insensitive).
// Output: scripts/data/youtube-channels.json { participantId: { channelId, via, label } } (+ unresolved list).
import fs from 'node:fs'
const { participants } = JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8'))
const slug = s => s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'p'
export const pid = p => p.avatar?.match(/\/avatars\/(.+)\.webp/)?.[1] ?? slug(p.vtuber)
const H = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Safari/537.36', 'accept-language': 'en'}
const norm = s => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
const prev = fs.existsSync('scripts/data/youtube-channels.json') ? JSON.parse(fs.readFileSync('scripts/data/youtube-channels.json', 'utf8')).channels : {}
// Pinned channel IDs for entries the label search can't resolve (checked by hand against the channel page).
const pinned = fs.existsSync('scripts/data/youtube-overrides.json') ? JSON.parse(fs.readFileSync('scripts/data/youtube-overrides.json', 'utf8')) : {}
const out = {}, unresolved = []
for (const p of participants) {
  const s = [p.stream, p.altStream].find(s => s?.platform === 'YouTube'); if (!s) continue
  const id = pid(p); let ch = null, via
  if (pinned[id]) { out[id] = { channelId: pinned[id], via: 'pinned', label: s.label, url: s.url ?? null }; continue }
  if (prev[id]?.label === s.label && prev[id]?.url === (s.url ?? null)) { out[id] = prev[id]; continue }
  await new Promise(r => setTimeout(r, 3000))
  try {
    if (s.url) {
      const m = s.url.match(/\/channel\/(UC[\w-]{22})/)
      if (m) { ch = m[1]; via = 'url' } else {
        const h = await (await fetch(s.url.replace('m.youtube', 'www.youtube'), { headers: H })).text()
        ch = h.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/)?.[1] ?? h.match(/"externalId":"(UC[\w-]{22})"/)?.[1] ?? h.match(/channel\/(UC[\w-]{22})"/)?.[1]; via = 'page'
      }
    } else {
      let m
      for (let i = 0; i < 4 && !m; i++) {
        if (i) await new Promise(r => setTimeout(r, 2500 * i))
        const h = await (await fetch('https://www.youtube.com/results?sp=EgIQAg%253D%253D&search_query=' + encodeURIComponent(s.label), { headers: H })).text()
        m = h.match(/ytInitialData = (\{.*?\});<\/script>/s)
      }
      const j = JSON.parse(m[1])
      const rs = []; JSON.stringify(j, (k, v) => { if (k === 'channelRenderer') rs.push(v); return v })
      const hit = rs.find(r => norm(r.title?.simpleText ?? '') === norm(s.label))
      if (hit) { ch = hit.channelId; via = 'search-exact' }
    }
  } catch (e) { console.error(p.vtuber, e.message) }
  if (ch) out[id] = { channelId: ch, via, label: s.label, url: s.url ?? null }; else unresolved.push({ id, vtuber: p.vtuber, label: s.label, url: s.url ?? null })
}
fs.writeFileSync('scripts/data/youtube-channels.json', JSON.stringify({ channels: out, unresolved }, null, 1) + '\n')
console.log(`resolved ${Object.keys(out).length}, unresolved ${unresolved.length}`)
unresolved.forEach(u => console.log(' -', u.vtuber, '|', u.label))
