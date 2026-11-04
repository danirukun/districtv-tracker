// Live-status QA with a mocked /api/live: "Live now" section under the hero (cards, watch buttons, Twitch, also-links), list badges,
// legacy ?live=1 ignored, hidden when nobody live, stale/failed/malformed API, stream credit, 1440/390/360 overflow.
// URL=http://localhost:4173 node scripts/live-qa.mjs   (SHOTS=dir to save screenshots)
import { chromium } from 'playwright'; import fs from 'node:fs'
const BASE = (process.env.URL ?? 'http://localhost:4173').replace(/\/$/, ''), PER = 48, SHOTS = process.env.SHOTS
const ps = BASE.includes('localhost') ? JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8')).participants : (await (await fetch(BASE + '/api/participants')).json()).participants
// 60 live people (more than one page): every YouTube person plus Twitch people to fill
const yt = ps.filter(p => [p.stream, p.altStream].some(s => s?.platform === 'YouTube'))
const pick = [...yt, ...ps.filter(p => !yt.includes(p))].slice(0, 60)
const now = new Date().toISOString()
const mk = list => ({ updatedAt: now, stale: false, people: Object.fromEntries(list.map((p, i) => [p.vtuber, { platform: 'YouTube', status: 'live', title: 'DistrictV day ' + i, url: 'https://www.youtube.com/watch?v=mock' + i, viewers: 100 * i + 5, start: now }])) })
const b = await chromium.launch(); const rows = []; let fail = 0
const ok = (l, c, x = '') => { if (!c) fail++; rows.push(`${c ? 'PASS' : 'FAIL'}  ${l}${x ? '  ' + x : ''}`) }
async function run(width, mock, fn) {
  const ctx = await b.newContext({ viewport: { width, height: 900 } }), page = await ctx.newPage(), errs = []
  page.on('pageerror', e => errs.push(e.message))
  await page.route('**/api/live', r => typeof mock === 'number' ? r.fulfill({ status: mock, body: 'err' }) : typeof mock === 'string' ? r.fulfill({ status: 200, contentType: 'application/json', body: mock }) : r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mock) }))
  page.load = async (q = '') => { await page.goto(BASE + '/' + q, { waitUntil: 'networkidle' }); await page.locator('[data-testid="list"] article').first().waitFor({ timeout: 15000 }).catch(() => {}) }
  await fn(page); ok(`w${width}: no page errors`, !errs.length, errs.join('; ')); await ctx.close()
}
const badges = p => p.locator('[data-testid="live-badge"]').count()
const cards = p => p.locator('[data-testid="list"] article').count()
const shown = async p => Number(await p.getByTestId('shown').getAttribute('data-count'))
const chipN = p => p.locator('[data-testid="live-now"] [data-live]').count()
const qp = (p, k) => new URL(p.url()).searchParams.get(k)
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
const L = mk(pick)
for (const w of [1440, 390]) {
  await run(w, L, async page => {
    await page.load()
    ok(`w${w}: live section lists 60`, await chipN(page) === 60, String(await chipN(page)))
    const onPage1 = ps.slice(0, PER).filter(p => L.people[p.vtuber]).length
    ok(`w${w}: badges on page 1 match live people there`, await badges(page) === onPage1, `${await badges(page)} vs ${onPage1}`)
    const a = page.locator('[data-testid="live-badge"]').first()
    const who = await a.evaluate(e => e.closest('article').dataset.vtuber)
    ok(`w${w}: badge links to stream`, await a.getAttribute('href') === L.people[who].url && await a.getAttribute('target') === '_blank')
    const rowL = await a.evaluate(e => [e.getBoundingClientRect().left, e.closest('article').querySelector('.pp-photo').getBoundingClientRect().left])
    ok(`w${w}: badge starts on card's left edge`, Math.abs(rowL[0] - rowL[1]) < 1.5, rowL.join(' '))
    ok(`w${w}: Holodex attribution in footer`, await page.getByTestId('holodex').getAttribute('href') === 'https://holodex.net' && (await page.getByTestId('stream-credit').innerText()) === 'Stream data from Holodex & Twitch' && await page.getByTestId('twitch-credit').getAttribute('href') === 'https://www.twitch.tv')
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${w}.png` })
    ok(`w${w}: no live filter chip in list`, await page.locator('[data-chip="live"]').count() === 0)
    ok(`w${w}: section sorted by viewers`, (await page.locator('[data-live]').first().getAttribute('data-live')) === pick[59].vtuber)
    const wb = page.locator('[data-live] [data-testid="live-watch"]').first(), wn = await wb.evaluate(e => e.closest('[data-live]').dataset.live)
    ok(`w${w}: watch button links stream, new tab`, await wb.getAttribute('href') === L.people[wn].url && await wb.getAttribute('target') === '_blank')
    ok(`w${w}: watch button shows viewers`, (await wb.innerText()).includes(String(L.people[wn].viewers >= 1000 ? '' : L.people[wn].viewers)))
    // legacy ?live=1 ignored and stripped; filters/pagination unaffected
    await page.load('?live=1&page=2'); await page.waitForTimeout(300)
    ok(`w${w}: legacy ?live=1 ignored (full list, page 2 kept, param dropped)`, await shown(page) === ps.length && qp(page, 'page') === '2' && qp(page, 'live') === null, page.url())
    await page.locator('[data-chip="platform"][data-value="Twitch"]').click(); await page.waitForTimeout(300)
    ok(`w${w}: filter change still resets to page 1`, qp(page, 'page') === null)
    ok(`w${w}: no horizontal overflow`, !(await overflow(page)))
  })
  // empty live list
  await run(w, mk([]), async page => {
    await page.load()
    ok(`w${w}: nobody live: section hidden, no heading`, await page.getByTestId('live-now').count() === 0 && !/Live now/.test(await page.locator('body').innerText()))
    ok(`w${w}: nobody live: full list, no badges`, await shown(page) === ps.length && await badges(page) === 0)
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/nobody-live-${w}.png` })
  })
  for (const [name, mock] of [['stale', { ...L, stale: true }], ['500', 500], ['malformed', '{not json'], ['bad url', { ...L, people: { [pick[0].vtuber]: { status: 'live', url: 'javascript:alert(1)' } } }], ['upcoming only', { ...L, people: { [pick[0].vtuber]: { ...L.people[pick[0].vtuber], status: 'upcoming' } } }]]) {
    await run(w, mock, async page => {
      await page.load()
      ok(`w${w}: ${name}: nobody live, site renders`, await badges(page) === 0 && await page.getByTestId('live-now').count() === 0 && await cards(page) === PER)
    })
  }
}
// Polling must not reuse a browser-cached snapshot: a later poll with nobody live clears the badges.
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }), page = await ctx.newPage(); let n = 0
  await page.clock.install()
  await page.route('**/api/live', r => { n++; r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(n === 1 ? L : { ...L, people: {} }) }) })
  await page.goto(BASE + '/', { waitUntil: 'networkidle' }); await page.locator('[data-testid="list"] article').first().waitFor({ timeout: 15000 }).catch(() => {})
  const before = await badges(page); await page.clock.runFor(61_000); await page.waitForTimeout(500)
  ok('poll: refetches each minute and clears ended streams', before > 0 && n >= 2 && await badges(page) === 0, `before=${before} polls=${n} after=${await badges(page)}`)
  await ctx.close()
}
// Twitch: badge links twitch.tv/login with the Twitch logo; a person live on both shows one badge plus an "also" link.
{
  const tw = ps.slice(0, 3), T = { updatedAt: now, stale: false, people: {
    [tw[0].vtuber]: { platform: 'Twitch', status: 'live', title: 'DistrictV2 day 2', url: 'https://www.twitch.tv/mocklogin', viewers: 321, start: now },
    [tw[1].vtuber]: { platform: 'YouTube', status: 'live', title: 'DV', url: 'https://www.youtube.com/watch?v=both', viewers: 900, start: now, also: [{ platform: 'Twitch', url: 'https://www.twitch.tv/both', viewers: 10 }] } } }
  for (const w of [1440, 390]) await run(w, T, async page => {
    await page.load(); const art = n => page.locator(`[data-testid="list"] article[data-vtuber="${tw[n].vtuber.replace(/"/g, '\\"')}"]`)
    const a = art(0).locator('[data-testid="live-badge"]')
    ok(`w${w}: twitch badge links twitch.tv/login`, await a.getAttribute('href') === 'https://www.twitch.tv/mocklogin', await a.getAttribute('href'))
    ok(`w${w}: twitch badge has icon + viewers, no emoji`, await a.locator('svg').count() >= 1 && /Live/.test(await a.innerText()) && !/\p{Extended_Pictographic}/u.test(await a.innerText()))
    ok(`w${w}: live on both: one badge + also link`, await art(1).locator('[data-testid="live-badge"]').count() === 1 && await art(1).locator('[data-testid="live-also"]').getAttribute('href') === 'https://www.twitch.tv/both')
    ok(`w${w}: section has both people`, await chipN(page) === 2, String(await chipN(page)))
    const sc = page.locator(`[data-live="${tw[0].vtuber.replace(/"/g, '\\"')}"] [data-testid="live-watch"]`)
    ok(`w${w}: section twitch button: Twitch icon, link, viewers`, await sc.getAttribute('data-platform') === 'Twitch' && await sc.getAttribute('href') === 'https://www.twitch.tv/mocklogin' && (await sc.innerText()).includes('321') && await sc.locator('svg').count() >= 2)
    const both = page.locator(`[data-live="${tw[1].vtuber.replace(/"/g, '\\"')}"] [data-testid="live-watch"]`)
    ok(`w${w}: section live on both: YouTube + Twitch buttons`, (await both.evaluateAll(es => es.map(e => e.dataset.platform))).join() === 'YouTube,Twitch')
    ok(`w${w}: twitch case no overflow`, !(await overflow(page)))
    if (SHOTS) await art(0).screenshot({ path: `${SHOTS}/twitch-badge-${w}.png` })
  })
}
// Live now section layout: directly under the hero, before the list; cards share a left edge with the list;
// mobile scrolls horizontally inside the row only; no page overflow; header stats without a status box.
for (const w of [1440, 390, 360]) await run(w, L, async page => {
  await page.load(); const sec = page.getByTestId('live-now')
  ok(`w${w}: section between header and main`, await sec.evaluate(e => e.previousElementSibling?.tagName === 'HEADER' && e.nextElementSibling?.tagName === 'MAIN'))
  const lx = await sec.locator('h2').evaluate(e => Math.round(e.getBoundingClientRect().left)), mx = await page.locator('main section').first().evaluate(e => Math.round(e.getBoundingClientRect().left)), cx = await sec.locator('[data-live]').first().evaluate(e => Math.round(e.getBoundingClientRect().left))
  ok(`w${w}: heading, first card and list share left edge`, lx === mx && cx === mx, `${lx} ${cx} ${mx}`)
  { const h = await page.evaluate(() => { const e = document.getElementById('live-now-h'), r = e.getBoundingClientRect(), row = document.querySelector('[data-testid="live-row"] [data-live]').getBoundingClientRect(), cs = getComputedStyle(e); return { tag: e.tagName, svg: e.querySelectorAll('svg').length, text: e.firstChild.textContent.trim(), fs: parseFloat(cs.fontSize), left: r.left, rowLeft: row.left, tt: cs.textTransform, ff: cs.fontFamily, ref: getComputedStyle(document.querySelector('main h2, footer h2, h2:not(#live-now-h)')).fontFamily } })
    ok(`w${w}: Live now is an h2 heading without icon`, h.tag === 'H2' && h.svg === 0 && /^live now$/i.test(h.text), h)
    ok(`w${w}: heading readable (>=20px) and uses site heading font`, h.fs >= 20 && h.ff === h.ref && h.tt === 'uppercase', h)
    ok(`w${w}: heading left edge = first card left edge`, Math.abs(h.left - h.rowLeft) <= 1, h) }
  ok(`w${w}: count shown`, (await page.getByTestId('live-count').innerText()) === '60')
  if (w < 640) { const g = await page.evaluate(() => { const r = document.querySelector('[data-testid=live-row]').getBoundingClientRect(), c = document.querySelector('[data-testid=live-row] > *').getBoundingClientRect(); return Math.round(r.bottom - c.bottom) }); ok(`w${w}: no empty band under the mobile live row`, g <= 10, g) ; const hs = await page.evaluate(() => [...document.querySelectorAll('[data-testid=live-row] > *')].map(c => Math.round(c.getBoundingClientRect().height))); ok(`w${w}: all mobile live cards same height`, new Set(hs).size === 1, hs.join(',')); const mz = await page.evaluate(() => [...document.querySelectorAll('[data-testid=live-row] > *')].map(c => Math.round(c.getBoundingClientRect().bottom - c.querySelector('.pp-mrz').getBoundingClientRect().bottom))); ok(`w${w}: MRZ pinned to card bottom`, mz.every(x => x <= 3), mz.join(',')) }
  ok(`w${w}: live cards never show the streamed platform twice`, await page.evaluate(() => [...document.querySelectorAll('article.passport')].every(c => { const live = new Set([...c.querySelectorAll('[data-testid=live-watch]')].map(a => a.dataset.platform)); const b = c.querySelector('[data-testid=live-badge]'); if (b) live.add(/twitch/i.test(b.innerText + b.href) ? 'Twitch' : 'YouTube'); return ![...c.querySelectorAll('a,span')].some(e => !e.matches('[data-testid=live-watch],[data-testid=live-badge],[data-testid=live-also]') && [...live].some(pl => e.textContent.trim().startsWith('Watch on ' + pl) || e.getAttribute('aria-label') === 'Also on ' + pl || e.title === 'Also streams on ' + pl)) })))
  ok(`w${w}: no status or dates box, plain dates line`, !/Event running|Event ended/.test(await page.locator('header').innerText()) && await page.locator('header dl').count() === 0 && /November 3 to 15, 2026/.test(await page.getByTestId('hero-meta').innerText()) && !/[–—]/.test(await page.getByTestId('hero-meta').innerText()))
  ok(`w${w}: header stats not clipped`, await page.locator('header dl dd').evaluateAll(es => es.every(e => e.scrollWidth <= e.clientWidth + 1)))
  ok(`w${w}: live card text not clipped horizontally`, await sec.locator('[data-live] [data-testid="live-watch"]').evaluateAll(es => es.every(e => e.scrollWidth <= e.clientWidth + 1)))
  if (w < 640) ok(`w${w}: row scrolls horizontally inside itself`, await page.getByTestId('live-row').evaluate(e => e.scrollWidth > e.clientWidth && getComputedStyle(e).overflowX === 'auto'))
  ok(`w${w}: no page overflow`, !(await overflow(page)))
  ok(`w${w}: pointer cursor on buttons/links/chips`, await page.evaluate(() => [...document.querySelectorAll('button:not(:disabled), a[href], [data-chip]')].slice(0, 80).every(e => getComputedStyle(e).cursor === 'pointer')))
  ok(`w${w}: disabled button not-allowed`, await page.evaluate(() => { const e = document.querySelector('button:disabled'); return !e || getComputedStyle(e).cursor === 'not-allowed' }))
  if (SHOTS && w !== 360) { await page.screenshot({ path: `${SHOTS}/live-on-${w}.png` }); await sec.screenshot({ path: `${SHOTS}/live-section-${w}.png` }) }
})
if (!BASE.includes('localhost')) { const r = await fetch(BASE + '/api/live?qa=' + Date.now()); ok('live API: browsers told not to cache', /no-store/.test(r.headers.get('cache-control') ?? ''), r.headers.get('cache-control') ?? '') }
await b.close()
console.log(rows.join('\n')); console.log(`\n${rows.length - fail}/${rows.length} passed`); process.exit(fail ? 1 : 0)
