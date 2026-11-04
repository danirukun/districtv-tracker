// Live-status QA with a mocked /api/live: badge, "Live now" chip with search/filters/pagination, URL state (?live=1),
// back/forward, empty state, stale/failed/malformed API, Holodex attribution, 1440/390 overflow.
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
const chipN = async p => Number(await p.locator('[data-chip="live"]').getAttribute('data-count'))
const qp = (p, k) => new URL(p.url()).searchParams.get(k)
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
const L = mk(pick)
for (const w of [1440, 390]) {
  await run(w, L, async page => {
    await page.load()
    ok(`w${w}: chip count = 60`, await chipN(page) === 60, String(await chipN(page)))
    const onPage1 = ps.slice(0, PER).filter(p => L.people[p.vtuber]).length
    ok(`w${w}: badges on page 1 match live people there`, await badges(page) === onPage1, `${await badges(page)} vs ${onPage1}`)
    const a = page.locator('[data-testid="live-badge"]').first()
    const who = await a.evaluate(e => e.closest('article').dataset.vtuber)
    ok(`w${w}: badge links to stream`, await a.getAttribute('href') === L.people[who].url && await a.getAttribute('target') === '_blank')
    const rowL = await a.evaluate(e => [e.getBoundingClientRect().left, e.closest('article').querySelector('.pp-photo').getBoundingClientRect().left])
    ok(`w${w}: badge starts on card's left edge`, Math.abs(rowL[0] - rowL[1]) < 1.5, rowL.join(' '))
    ok(`w${w}: Holodex attribution in footer`, await page.getByTestId('holodex').getAttribute('href') === 'https://holodex.net' && (await page.getByTestId('holodex').innerText()) === 'Live data from Holodex')
    await page.locator('[data-chip="pf"], [data-chip="platform"][data-value="All"]').first().scrollIntoViewIfNeeded()
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/home-${w}.png` })
    // go to page 2, then turn on live: resets to page 1, URL live=1
    await page.locator('[data-page="2"]').click(); await page.waitForTimeout(300)
    await page.locator('[data-chip="live"]').click(); await page.waitForTimeout(300)
    ok(`w${w}: live filter shows 60`, await shown(page) === 60, String(await shown(page)))
    ok(`w${w}: live=1 in URL, page reset`, qp(page, 'live') === '1' && qp(page, 'page') === null, page.url())
    ok(`w${w}: every card has badge`, await cards(page) === await badges(page) && await cards(page) === PER)
    ok(`w${w}: 2 pages with live`, await page.locator('[data-page]').count() === 2)
    await page.locator('[data-page="2"]').click(); await page.waitForTimeout(300)
    ok(`w${w}: live page 2 has 12`, await cards(page) === 12 && qp(page, 'page') === '2' && qp(page, 'live') === '1', page.url())
    if (SHOTS) { await page.locator('[data-chip="live"]').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${SHOTS}/live-filter-${w}.png` }) }
    // combine with search
    const tgt = pick[5]; await page.locator('input').fill(tgt.vtuber); await page.waitForTimeout(300)
    ok(`w${w}: live + search`, await shown(page) >= 1 && qp(page, 'page') === null && await cards(page) === await badges(page), String(await shown(page)))
    await page.locator('input').fill(''); await page.waitForTimeout(200)
    // combine with platform filter
    const plat = pick[0].stream.platform; await page.locator(`[data-chip="platform"][data-value="${plat}"]`).click(); await page.waitForTimeout(300)
    const exp = pick.filter(p => p.stream.platform === plat).length
    ok(`w${w}: live + platform ${plat}`, await shown(page) === exp, `${await shown(page)} vs ${exp}`)
    ok(`w${w}: platform chip counts include live`, Number(await page.locator(`[data-chip="platform"][data-value="${plat}"]`).getAttribute('data-count')) === exp)
    await page.locator(`[data-chip="platform"][data-value="All"]`).click(); await page.waitForTimeout(200)
    // agency filter
    const grp = pick.find(p => p.group)?.group; await page.locator(`[data-chip="agency"][data-value="${grp}"]`).click(); await page.waitForTimeout(300)
    const ag = pick.filter(p => (p.group ?? '').toLowerCase().replace(/\s/g, '') === grp.toLowerCase().replace(/\s/g, '')).length
    ok(`w${w}: live + agency ${grp}`, await shown(page) >= ag && await cards(page) === await badges(page), `${await shown(page)} >= ${ag}`)
    ok(`w${w}: live chip count reflects agency`, await chipN(page) === await shown(page))
    await page.locator(`[data-chip="agency"][data-value="All"]`).click(); await page.waitForTimeout(200)
    ok(`w${w}: no horizontal overflow`, !(await overflow(page)))
    // back/forward
    await page.locator('[data-chip="live"]').click(); await page.waitForTimeout(300)
    ok(`w${w}: toggle off clears live=1`, qp(page, 'live') === null && await shown(page) === ps.length)
    // deep link
    await page.load('?live=1&page=2')
    ok(`w${w}: deep link ?live=1&page=2`, await shown(page) === 60 && await cards(page) === 12 && await page.locator('[data-chip="live"][aria-pressed="true"]').count() === 1, `${await shown(page)} ${await cards(page)}`)
    await page.route('**/api/live', async r => { await new Promise(x => setTimeout(x, 2500)); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L) }) })
    await page.goto(BASE + '/?live=1&page=2'); await page.waitForTimeout(4000)
    ok(`w${w}: cold load ?live=1&page=2 with slow /api/live keeps page 2`, qp(page, 'page') === '2' && await cards(page) === 12, page.url())
    await page.load('?live=1'); await page.locator('[data-page="2"]').click(); await page.waitForTimeout(300); await page.goBack(); await page.waitForTimeout(400)
    ok(`w${w}: back keeps live filter`, qp(page, 'live') === '1' && await shown(page) === 60 && qp(page, 'page') === null, page.url())
  })
  // empty live list
  await run(w, mk([]), async page => {
    await page.load('?live=1')
    ok(`w${w}: empty: 0 shown, chip 0`, await shown(page) === 0 && await chipN(page) === 0)
    const t = await page.locator('main').innerText()
    ok(`w${w}: empty: clear-filters state`, /No one matches/.test(t) && /live now/.test(t))
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/empty-${w}.png` })
    await page.getByRole('button', { name: 'Clear filters' }).click(); await page.waitForTimeout(300)
    ok(`w${w}: clear filters drops live=1`, qp(page, 'live') === null && await shown(page) === ps.length)
    ok(`w${w}: empty: no badges`, await badges(page) === 0)
  })
  for (const [name, mock] of [['stale', { ...L, stale: true }], ['500', 500], ['malformed', '{not json'], ['bad url', { ...L, people: { [pick[0].vtuber]: { status: 'live', url: 'javascript:alert(1)' } } }], ['upcoming only', { ...L, people: { [pick[0].vtuber]: { ...L.people[pick[0].vtuber], status: 'upcoming' } } }]]) {
    await run(w, mock, async page => {
      await page.load()
      ok(`w${w}: ${name}: nobody live, site renders`, await badges(page) === 0 && await chipN(page) === 0 && await cards(page) === PER)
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
    ok(`w${w}: live chip counts twitch people`, await chipN(page) === 2, String(await chipN(page)))
    ok(`w${w}: twitch case no overflow`, !(await overflow(page)))
    if (SHOTS) await art(0).screenshot({ path: `${SHOTS}/twitch-badge-${w}.png` })
  })
}
if (!BASE.includes('localhost')) { const r = await fetch(BASE + '/api/live?qa=' + Date.now()); ok('live API: browsers told not to cache', /no-store/.test(r.headers.get('cache-control') ?? ''), r.headers.get('cache-control') ?? '') }
await b.close()
console.log(rows.join('\n')); console.log(`\n${rows.length - fail}/${rows.length} passed`); process.exit(fail ? 1 : 0)
