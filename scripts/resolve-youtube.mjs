// Resolves YouTube UC… channel IDs for every participant with a YouTube stream.
// Order: scripts/data/youtube-overrides.json pin (always wins) > cached result with same label/url > URL > name search.
// URL entries: /channel/UC… directly, otherwise (@handle, /c/, /user/) read the channel page.
// Name-only entries: query variants of the label (full, without 【…】/[…] tags, each " / " part) against
// Holodex autocomplete (when HOLODEX_API_KEY is set; never printed) and then YouTube channel search.
// A hit is accepted only when its channel title equals the sheet label (NFKC, case and whitespace-insensitive).
// Why variants: YouTube's channel search returns nothing for full titles containing 【…】, which is how most
// agency labels look, so the old single full-label query silently resolved nothing.
// Output: scripts/data/youtube-channels.json { channels: { participantId: { channelId, via, label, url } }, unresolved }.
import fs from 'node:fs'
const { participants } = JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8'))
const slug = s => s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'p'
export const pid = p => p.avatar?.match(/\/avatars\/(.+)\.webp/)?.[1] ?? slug(p.vtuber)
const H = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Safari/537.36', 'accept-language': 'en', cookie: 'CONSENT=YES+1' }
const KEY = process.env.HOLODEX_API_KEY
const norm = s => (s ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const read = f => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null
const prev = read('scripts/data/youtube-channels.json')?.channels ?? {}
const pinned = read('scripts/data/youtube-overrides.json') ?? {}
const UC = /^UC[\w-]{22}$/

async function get(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(2000 * i)
    try { const r = await fetch(url, { headers: H }); if (r.ok) return await r.text(); if (r.status === 404) return null } catch { }
  }
  throw new Error('fetch failed ' + url.replace(/\?.*/, ''))
}
// ytInitialData appears as `var ytInitialData = {...};` or `window["ytInitialData"] = {...};`.
function initialData(h) {
  const m = h?.match(/ytInitialData"?\]?\s*=\s*(\{.*?\});\s*<\/script>/s); if (!m) return null
  try { return JSON.parse(m[1]) } catch { return null }
}
// Collect {channelId, title} from any renderer shape (channelRenderer today, view models tomorrow).
function channelsIn(j) {
  const out = [], txt = t => typeof t === 'string' ? t : t?.simpleText ?? t?.content ?? t?.runs?.map(r => r.text).join('')
  JSON.stringify(j, (k, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const id = v.channelId ?? v.browseEndpoint?.browseId, title = txt(v.title)
      if (typeof id === 'string' && UC.test(id) && title) out.push({ channelId: id, title })
    }
    return v
  })
  return out
}
async function fromPage(url) {
  const h = await get(url.replace('m.youtube', 'www.youtube')); if (!h) return null
  return h.match(/<meta itemprop="identifier" content="(UC[\w-]{22})"/)?.[1] ?? h.match(/"externalId":"(UC[\w-]{22})"/)?.[1]
    ?? h.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/)?.[1] ?? null
}
const variants = label => [...new Set([label, label.replace(/[【\[].*?[】\]]/g, ' '), ...label.replace(/[【\[].*?[】\]]/g, ' ').split(/\s+\/\s+/)]
  .map(s => s.replace(/\s+/g, ' ').trim()).filter(s => s.length > 1))]
async function byName(label) {
  const want = norm(label)
  for (const q of variants(label)) {
    if (KEY) {
      try {
        const r = await fetch('https://holodex.net/api/v2/search/autocomplete?q=' + encodeURIComponent(q), { headers: { 'X-APIKEY': KEY, 'user-agent': 'districtv-tracker (danirukun.com)' } })
        if (r.ok) { const hit = (await r.json()).find(x => x.type === 'channel' && norm(x.text) === want && UC.test(x.value)); if (hit) return [hit.value, 'holodex'] }
      } catch { }
    }
    await sleep(1500)
    const hit = channelsIn(initialData(await get('https://www.youtube.com/results?sp=EgIQAg%253D%253D&search_query=' + encodeURIComponent(q)))).find(c => norm(c.title) === want)
    if (hit) return [hit.channelId, 'search-exact']
  }
  return [null]
}

const out = {}, unresolved = []
for (const p of participants) {
  const s = [p.stream, p.altStream].find(s => s?.platform === 'YouTube'); if (!s) continue
  const id = pid(p), url = s.url ?? null; let ch = null, via, err
  if (pinned[id]) { out[id] = { channelId: pinned[id], via: 'pinned', label: s.label, url }; continue }
  if (prev[id]?.label === s.label && prev[id]?.url === url && prev[id]?.via !== 'pinned') { out[id] = prev[id]; continue }
  try {
    const m = url?.match(/\/channel\/(UC[\w-]{22})/)
    if (m) { ch = m[1]; via = 'url' } else if (url) { ch = await fromPage(url); via = 'page' }
    if (!ch) [ch, via] = await byName(s.label)
  } catch (e) { err = e.message }
  if (ch) out[id] = { channelId: ch, via, label: s.label, url }
  else unresolved.push({ id, vtuber: p.vtuber, label: s.label, url, reason: err ?? 'no channel titled exactly like the label' })
}
fs.writeFileSync('scripts/data/youtube-channels.json', JSON.stringify({ channels: out, unresolved }, null, 1) + '\n')
console.log(`resolved ${Object.keys(out).length}, unresolved ${unresolved.length}`)
for (const u of unresolved) console.log(` - ${u.vtuber} | ${u.label} | ${u.reason}`)
if (unresolved.length) process.exitCode = 2
