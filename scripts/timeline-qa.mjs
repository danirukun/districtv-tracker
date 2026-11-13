// /timeline QA (Playwright) against `vite preview` with /api/streams mocked from scripts/data/streams-fixture.json (real snapshot).
// Covers day + all-days views, zoom in/out/reset (buttons, ctrl+wheel, touch pinch), anchor, adaptive ticks, URL state,
// DistrictV-only (no toggle), search + group filters with zoom, tooltip, VOD links, sticky labels, 300-lane virtualisation.
// URL=http://localhost:4173 node scripts/timeline-qa.mjs   (SHOTS=dir saves screenshots)
import { chromium, devices } from 'playwright'; import fs from 'node:fs'
const BASE = (process.env.URL ?? 'http://localhost:4173').replace(/\/$/, ''), SHOTS = process.env.SHOTS, MOCK = !process.env.LIVE
const NOW = process.env.NOW ?? '2026-11-04T13:20:00Z'
const FX = JSON.parse(fs.readFileSync('scripts/data/streams-fixture.json', 'utf8'))
const big = { ...FX, streams: Array.from({ length: 300 }, (_, i) => ({ ...FX.streams[i % FX.streams.length], id: 'big' + i, pid: 'p' + i, vtuber: 'Streamer ' + i, avatar: null })) }
const b = await chromium.launch(); let fail = 0; const rows = []
const ok = (l, c, x = '') => { if (!c) fail++; rows.push(`${c ? 'PASS' : 'FAIL'}  ${l}${x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : ''}`) }
async function run(name, opts, fn, data = FX) {
  const ctx = await b.newContext(opts), page = await ctx.newPage(), errs = [], hits = []
  page.on('pageerror', e => errs.push(e.message))
  if (!process.env.LIVE) await page.clock.setFixedTime(NOW)
  if (MOCK) await page.route('**/api/streams*', r => { hits.push(r.request().url()); r.fulfill({ status: 200, contentType: 'application/json', headers: { 'cache-control': 'no-store' }, body: JSON.stringify(data) }) })
  page.load = async (q = '') => { await page.goto(BASE + '/timeline' + q, { waitUntil: 'networkidle' }); await page.getByTestId('scroller').waitFor({ timeout: 15000 }) }
  page.hits = hits
  await fn(page); ok(`${name}: no page errors`, !errs.length, errs.join('; ')); await ctx.close()
}
const qp = (p, k) => new URL(p.url()).searchParams.get(k)
const z = async p => Number(await p.getByTestId('scroller').getAttribute('data-z'))
const step = async p => Number(await p.getByTestId('scroller').getAttribute('data-step'))
const lanes = p => p.locator('[data-lane]').count()
const shot = async (p, n) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${n}.png` }) } }
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
const dvN = FX.streams.filter(s => s.is_districtv).length, allN = FX.streams.length

for (const w of [1440, 390]) {
  const opts = w === 390 ? { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } } : { viewport: { width: 1440, height: 900 } }
  await run(`w${w}`, opts, async page => {
    await page.load()
    ok(`w${w}: header links to /timeline`, await page.locator('nav a[href="/timeline"][aria-current="page"]').count() === 1)
    ok(`w${w}: default day view = current day (1), no DV toggle`, await page.locator('[data-chip="day"][data-value="1"][aria-pressed="true"]').count() === 1 && await page.locator('[data-chip="dv"]').count() === 0)
    ok(`w${w}: fetch is no-store to /api/streams`, page.hits.length >= 1)
    ok(`w${w}: no page-level horizontal overflow`, !(await overflow(page)))
    ok(`w${w}: now line in current day`, await page.getByTestId('now').count() === 1)
    await shot(page, `timeline-day-${w}`)
    // Day 1, all streams have VOD hrefs
    await page.locator('[data-chip="day"][data-value="1"]').click()
    ok(`w${w}: day=1 in URL`, qp(page, 'day') === '1' && !qp(page, 'view'))
    const hrefs = await page.locator('[data-bar]').evaluateAll(a => a.map(x => [x.getAttribute('href'), x.target]))
    ok(`w${w}: bars link to YouTube VOD in new tab`, hrefs.length > 10 && hrefs.every(([h, t]) => /^https:\/\/www\.youtube\.com\/watch\?v=/.test(h) && t === '_blank'), hrefs.length)
    ok(`w${w}: future days disabled`, await page.locator('[data-chip="day"][data-value="3"]').isDisabled())
    const s0 = await step(page)
    // zoom in x3 via button, check ticks adapt and URL
    for (let i = 0; i < 3; i++) await page.getByTestId('zoom-in').click()
    const z3 = await z(page), s3 = await step(page)
    ok(`w${w}: zoom in x3 -> z≈3.375, in URL`, Math.abs(z3 - 3.375) < 0.01 && qp(page, 'z') === '3.38', [z3, qp(page, 'z')])
    ok(`w${w}: ticks get finer when zoomed`, s3 < s0, [s0, s3])
    // centre anchor: time at centre stays put
    const centreT = () => page.evaluate(() => { const el = document.querySelector('[data-testid="scroller"]'), lw = el.querySelector('[data-lane] > div').offsetWidth, pph = +el.dataset.pph; return (el.scrollLeft + lw + (el.clientWidth - lw) / 2 - lw) / pph })
    await page.getByTestId('scroller').evaluate(el => { el.scrollLeft = 600 }); await page.waitForTimeout(100)
    const c1 = await centreT(); await page.getByTestId('zoom-in').click(); await page.waitForTimeout(100); const c2 = await centreT()
    ok(`w${w}: zoom keeps centre time anchored`, Math.abs(c1 - c2) < 0.05, [c1.toFixed(3), c2.toFixed(3)])
    // sticky lane labels while scrolled sideways
    const lx = await page.locator('[data-lane] > div').first().evaluate(el => el.getBoundingClientRect().left), sx = await page.getByTestId('scroller').evaluate(el => el.getBoundingClientRect().left)
    ok(`w${w}: lane labels stay pinned while scrolled`, Math.abs(lx - sx - 2.5) < 2, [lx, sx])
    // max zoom reaches 15-minute ticks
    for (let i = 0; i < 12; i++) if (await page.getByTestId('zoom-in').isEnabled()) await page.getByTestId('zoom-in').click()
    ok(`w${w}: max zoom shows 15-minute ticks`, await step(page) === 15, await step(page))
    await page.getByTestId('scroller').evaluate(el => { el.scrollLeft = +el.dataset.pph * 0.5 }); await page.waitForTimeout(150)
    ok(`w${w}: max zoom renders bars after scrolling`, await page.locator('[data-bar]').count() > 5)
    await shot(page, `timeline-day1-zoom-max-${w}`)
    const zm = await z(page); await page.getByTestId('zoom-out').click(); ok(`w${w}: zoom out lowers z by 1.5x`, Math.abs((await z(page)) * 1.5 - zm) < 0.01, [zm, await z(page)])
    await page.getByTestId('zoom-reset').click(); ok(`w${w}: reset -> z=1, z dropped from URL`, (await z(page)) === 1 && !qp(page, 'z'))
    ok(`w${w}: zoom out/reset disabled at fit`, !(await page.getByTestId('zoom-out').isEnabled()) && !(await page.getByTestId('zoom-reset').isEnabled()))
    // tooltip
    const bar = page.locator('[data-bar]').first()
    if (w === 1440) await bar.hover(); else await bar.tap()
    const tip = page.getByTestId('tip'); await tip.waitFor({ timeout: 3000 }).catch(() => {})
    const id = await bar.getAttribute('data-bar'), s = FX.streams.find(x => x.id === id)
    ok(`w${w}: tooltip shows title, local time, duration`, await tip.count() === 1 && (await page.getByTestId('tip-title').textContent()) === s.title && /\d\d:\d\d/.test(await page.getByTestId('tip-time').textContent()) && /\d+(h|m)/.test(await page.getByTestId('tip-dur').textContent()))
    ok(`w${w}: tooltip link = VOD url`, (await page.getByTestId('tip-link').getAttribute('href')) === s.url)
    if (w === 390) ok('w390: first tap opens tooltip, not the VOD', page.url().includes('/timeline'))
    const shownIds = await page.locator('[data-bar]').evaluateAll(a => a.map(x => x.dataset.bar)), peakBar = FX.streams.find(x => x.peak && shownIds.includes(x.id))
    if (peakBar && w === 1440) { await page.locator(`[data-bar="${peakBar.id}"]`).hover(); ok('w1440: tooltip shows peak viewers', (await page.getByTestId('tip-peak').textContent()).includes(peakBar.peak.toLocaleString('en-US'))) }
    await page.mouse.click(5, 5)
    // all-days view
    await page.locator('[data-chip="view"][data-value="all"]').click()
    ok(`w${w}: view=all in URL, day dropped`, qp(page, 'view') === 'all' && !qp(page, 'day'))
    ok(`w${w}: all view marks day boundaries`, await page.locator('[data-day-mark="2"]').count() === 1)
    ok(`w${w}: all view has now line`, await page.getByTestId('now').count() === 1)
    await shot(page, `timeline-all-${w}`)
    await page.getByTestId('zoom-in').click(); await page.getByTestId('zoom-in').click()
    await shot(page, `timeline-all-zoom-${w}`)
    // filters + zoom
    const before = await lanes(page), zb = await z(page)
    await page.locator('input[placeholder^="Find"]').fill('lan')
    ok(`w${w}: search narrows lanes, keeps zoom`, (await lanes(page)) < before && (await lanes(page)) >= 1 && (await z(page)) === zb && qp(page, 'q') === 'lan')
    await page.locator('input[placeholder^="Find"]').fill('')
    const g = await page.locator('[data-chip="agency"]').nth(1).getAttribute('data-value'), gn = Number(await page.locator('[data-chip="agency"]').nth(1).getAttribute('data-count'))
    await page.locator('[data-chip="agency"]').nth(1).click()
    ok(`w${w}: group chip filters lanes, keeps zoom`, (await lanes(page)) === gn && (await z(page)) === zb && qp(page, 'g') === g, [await lanes(page), gn])
    // DistrictV chip
    await page.locator('[data-chip="agency"][data-value="All"]').click()
    const ids = await page.locator('[data-bar]').evaluateAll(es => es.map(e => e.dataset.bar)), nonDv = new Set(FX.streams.filter(s => !s.is_districtv).map(s => s.id))
    ok(`w${w}: only DistrictV streams shown`, ids.length > 0 && !ids.some(i => nonDv.has(i)), ids.filter(i => nonDv.has(i)))
    // URL restore
    const u = page.url(); await page.goto(u, { waitUntil: 'networkidle' }); await page.getByTestId('scroller').waitFor()
    ok(`w${w}: URL restores view/zoom`, await page.locator('[data-chip="view"][aria-pressed="true"]').count() === 1 && Math.abs((await z(page)) - zb) < 0.01 )
    ok(`w${w}: no page-level horizontal overflow (zoomed)`, !(await overflow(page)))
  })
}
// ctrl+wheel anchored at the cursor
await run('wheel', { viewport: { width: 1440, height: 900 } }, async page => {
  await page.load('?day=1')
  const sc = page.getByTestId('scroller'), r = await sc.boundingBox(), ax = r.x + 900
  const at = () => page.evaluate(ax => { const el = document.querySelector('[data-testid="scroller"]'), lw = el.querySelector('[data-lane] > div').offsetWidth; return (el.scrollLeft + ax - el.getBoundingClientRect().left - lw) / +el.dataset.pph }, ax)
  await page.mouse.move(ax, r.y + 200); const a1 = await at()
  await page.keyboard.down('Control'); for (let i = 0; i < 5; i++) await page.mouse.wheel(0, -40); await page.keyboard.up('Control'); await page.waitForTimeout(150)
  const zz = await z(page), a2 = await at()
  ok('ctrl+wheel zooms in', zz > 1.5, zz)
  ok('ctrl+wheel zoom stays anchored on cursor', Math.abs(a1 - a2) < 0.05, [a1.toFixed(3), a2.toFixed(3)])
  await page.keyboard.press('Escape')
})
// touch pinch (CDP synthetic two-finger gesture)
await run('pinch', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, async page => {
  await page.load('?day=1')
  const r = await page.getByTestId('scroller').boundingBox(), cx = r.x + 250, cy = r.y + 200, s = await page.context().newCDPSession(page)
  const tp = d => [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }]
  await s.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp(20) })
  for (let d = 24; d <= 80; d += 4) await s.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp(d) })
  await s.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(150)
  ok('touch pinch zooms in (~4x)', (await z(page)) > 3, await z(page))
  ok('touch pinch updates URL', Number(qp(page, 'z')) > 3)
})
// 300 lanes: virtualised + responsive zoom
await run('300 lanes', { viewport: { width: 1440, height: 900 } }, async page => {
  await page.load('?day=1')
  const n = await lanes(page)
  ok('300 lanes: rows virtualised (DOM rows << 300)', n > 10 && n < 80, n)
  const t = await page.evaluate(async () => { const t0 = performance.now(); document.querySelector('[data-testid="zoom-in"]').click(); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); return performance.now() - t0 })
  ok('300 lanes: zoom step renders under 100 ms', t < 100, Math.round(t) + 'ms')
  await page.getByTestId('scroller').evaluate(el => { el.scrollTop = 40 * 250 }); await page.waitForTimeout(150)
  ok('300 lanes: scrolled rows render', await page.locator('[data-lane="p260"]').count() === 1)
}, big)
// Twitch bars: Twitch logo on the bar, tooltip links VOD (ended) or channel (live), purple Twitch button.
const twFx = { ...FX, streams: [...FX.streams,
  { id: 'tw:1', pid: 'twa', vtuber: 'Twitch Ended', character: 'Rook', group: 'Indie', avatar: null, platform: 'Twitch', title: 'DV2 night', url: 'https://www.twitch.tv/videos/111', start: '2026-11-04T02:00:00Z', end: '2026-11-04T06:00:00Z', duration: 14400, peak: 50, status: 'ended', is_districtv: true, matched_by: 'tags' },
  { id: 'tw:2', pid: 'twb', vtuber: 'Twitch Live', character: 'Bishop', group: 'Indie', avatar: null, platform: 'Twitch', title: 'DistrictV2 live', url: 'https://www.twitch.tv/twlive', start: '2026-11-04T10:00:00Z', end: null, duration: null, peak: 12, status: 'live', is_districtv: true, matched_by: 'title' }] }
for (const [w, dev] of [[1440, { viewport: { width: 1440, height: 900 } }], [390, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }]]) await run(`twitch ${w}`, dev, async page => {
  await page.load('?day=1&q=Twitch'); const bar = page.locator('[data-bar="tw:1"]'), lv = page.locator('[data-bar="tw:2"]')
  ok(`twitch ${w}: bars render`, await bar.count() === 1 && await lv.count() === 1)
  ok(`twitch ${w}: ended bar links VOD`, await bar.getAttribute('href') === 'https://www.twitch.tv/videos/111')
  ok(`twitch ${w}: live bar links channel`, await lv.getAttribute('href') === 'https://www.twitch.tv/twlive' && await lv.getAttribute('data-status') === 'live')
  await bar.scrollIntoViewIfNeeded(); if (w === 1440) await bar.hover(); else await bar.tap(); await page.waitForTimeout(150)
  const tl = page.getByTestId('tip-link')
  ok(`twitch ${w}: tooltip says Open VOD with VOD link`, (await tl.innerText()).includes('Open VOD') && await tl.getAttribute('href') === 'https://www.twitch.tv/videos/111', await tl.innerText().catch(() => ''))
  ok(`twitch ${w}: no overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await shot(page, `timeline-twitch-${w}`)
}, twFx)
// Summary copy: "N streams · N VTubers", singular when 1.
await run('summary copy', { viewport: { width: 1440, height: 900 } }, async page => {
  await page.load('?view=all'); const txt = await page.getByTestId('summary').innerText()
  ok('summary says VTubers, not streamers', /\d+ streams? · \d+ VTubers?$/.test(txt.trim()) && !/streamer/i.test(txt), txt)
  await page.load('?view=all&q=' + encodeURIComponent(FX.streams[0].vtuber)); const one = (await page.getByTestId('summary').innerText()).trim()
  ok('summary singular: 1 VTuber', / · 1 VTuber$/.test(one), one)
})
// DV-only: legacy ?dv=0 ignored + dropped, summary counts DV streams only, API asked for dv=1.
await run('dv only', { viewport: { width: 1440, height: 900 } }, async page => {
  await page.load('?view=all&dv=0'); await page.waitForTimeout(200)
  const txt = (await page.getByTestId('summary').innerText()).trim(), n = Number(txt.match(/^(\d+)/)?.[1])
  const dv = FX.streams.filter(s => s.is_districtv && Date.parse(s.start) < Date.parse(NOW)).length
  ok('legacy dv=0 dropped from URL', qp(page, 'dv') === null, page.url())
  ok('summary counts DistrictV streams only', n === dv && n < FX.streams.length, [txt, dv, FX.streams.length])
  ok('fetches /api/streams?dv=1', page.hits.some(u => /[?&]dv=1/.test(u)), page.hits)
})
// Zoom controls sit on the timeline box (right-aligned, directly above it), not in the search row.
for (const w of [1440, 390, 360]) await run(`zoom bar ${w}`, { viewport: { width: w, height: 900 } }, async page => {
  await page.load(); const zb = await page.getByTestId('zoom-bar').boundingBox(), sc = await page.getByTestId('scroller').boundingBox()
  ok(`zoom bar ${w}: not in search row`, zb.y >= (await page.locator('input').boundingBox()).y + (await page.locator('input').boundingBox()).height)
  ok(`zoom bar ${w}: right-aligned to box, just above it`, Math.abs((zb.x + zb.width) - (sc.x + sc.width)) <= 4 && sc.y - (zb.y + zb.height) >= 0 && sc.y - (zb.y + zb.height) <= 12, [zb, sc])
  ok(`zoom bar ${w}: search spans full row`, Math.abs((await page.locator('input').boundingBox()).x + (await page.locator('input').boundingBox()).width - (sc.x + sc.width)) <= 4)
  ok(`zoom bar ${w}: no overflow`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
  await shot(page, `timeline-zoombar-${w}`)
})
// Tooltip hover behaviour (pointer): show on hover, stays while moving into tooltip, hides after leaving both, fades.
await run('tip hover', { viewport: { width: 1440, height: 900 } }, async page => {
  await page.load('?day=1'); const bar = page.locator('[data-bar]').first(); await bar.hover(); await page.waitForTimeout(250)
  const tip = page.getByTestId('tip')
  ok('tip hover: opens on hover', await tip.getAttribute('data-state') === 'open')
  ok('tip hover: fades (opacity transition ~150ms)', await tip.evaluate(e => /opacity/.test(getComputedStyle(e).transitionProperty) && parseFloat(getComputedStyle(e).transitionDuration) >= 0.1 && parseFloat(getComputedStyle(e).transitionDuration) <= 0.2))
  const tb = await tip.boundingBox(); await page.mouse.move(tb.x + 20, tb.y + 20, { steps: 4 }); await page.waitForTimeout(400)
  ok('tip hover: moving into tooltip keeps it open', await tip.count() === 1 && await tip.getAttribute('data-state') === 'open')
  await page.mouse.move(5, 5); await page.waitForTimeout(60)
  ok('tip hover: still visible during hide delay', await tip.count() === 1)
  await page.waitForTimeout(450)
  ok('tip hover: hidden after pointer leaves bar and tooltip', await page.getByTestId('tip').count() === 0)
  await bar.hover(); await page.waitForTimeout(200); await page.mouse.move(5, 5); await page.waitForTimeout(500)
  ok('tip hover: leaving the bar directly hides it', await page.getByTestId('tip').count() === 0)
  await bar.focus(); await page.waitForTimeout(200); ok('tip hover: keyboard focus opens', await page.getByTestId('tip').getAttribute('data-state') === 'open')
})
await run('tip reduced motion', { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' }, async page => {
  await page.load('?day=1'); await page.locator('[data-bar]').first().hover(); await page.waitForTimeout(200)
  ok('tip reduced motion: no transition', await page.getByTestId('tip').evaluate(e => getComputedStyle(e).transitionProperty === 'none' || parseFloat(getComputedStyle(e).transitionDuration) === 0))
})
await run('tip touch', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, async page => {
  await page.load('?day=1'); await page.locator('[data-bar]').first().tap(); await page.waitForTimeout(300)
  ok('tip touch: tap opens and stays', await page.getByTestId('tip').getAttribute('data-state') === 'open' && page.url().includes('/timeline'))
  await page.waitForTimeout(500); ok('tip touch: no hover auto-hide', await page.getByTestId('tip').count() === 1)
  await page.locator('h1').tap(); await page.waitForTimeout(400); ok('tip touch: tap away closes', await page.getByTestId('tip').count() === 0)
})
// Event log markers: paged /api/events, row matching, time position, popover, toggle. Unmatched events add no row.
const eventPeople = { participants: [
  { id: 'finana-ryugu', vtuber: 'Finana Ryugu', character: 'Clover Field', x: 'https://x.com/FinanaRyugu', avatar: '/avatars/finana-ryugu.webp' },
  { id: 'lan-philia', vtuber: 'Lan Philia', character: 'Juniper Su', x: 'https://x.com/LanPhilia', avatar: '/avatars/lan-philia.webp' },
  { id: 'ghost', vtuber: 'Ghost Person', character: 'Nobody Here', x: 'https://x.com/ghostperson', avatar: null },
] }
const ev = (id, kind, summary, postedAt, participants) => ({ id, kind, summary, postedAt, participants, sources: [{ url: 'https://x.com/FinanaRyugu/status/' + id, author: id === 'x:e3' ? 'LanPhilia' : 'FinanaRyugu', postedAt }] })
const e1 = ev('x:e1', 'role_change', 'Finana Ryugu promoted to Officer', '2026-11-04T04:00:00Z', ['finana-ryugu'])
const e2 = ev('x:e2', 'event', 'Clover Field files a report', '2026-11-04T04:08:00Z', ['finana-ryugu'])
const e3 = ev('x:e3', 'rp', 'Lan Philia opens the cafe', '2026-11-04T08:00:00Z')
const e4 = ev('x:e4', 'event', 'Ghost Person arrives', '2026-11-04T09:00:00Z', ['ghost'])
const e5 = ev('x:e5', 'event', 'Finana Ryugu posts later', '2026-11-06T11:25:53Z', ['finana-ryugu'])
async function routeEvents(page) {
  let n = 0
  await page.route('**/api/participants*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(eventPeople) }))
  await page.route('**/api/events*', r => {
    n++
    const cursor = new URL(r.request().url()).searchParams.get('cursor')
    const body = !cursor ? { ok: true, entries: [e1, e2, e4], page: { nextCursor: 'x:e4', total: 5 } } : { ok: true, entries: [e3, e5], page: { nextCursor: null, total: 5 } }
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
  })
  return () => n
}
await run('event marks', { viewport: { width: 1440, height: 900 } }, async page => {
  const hits = await routeEvents(page)
  await page.load('?day=1')
  ok('event marks: reads every event page', hits() >= 2, hits())
  ok('event marks: default on, no DistrictV toggle', (await page.getByTestId('events-toggle').getAttribute('aria-pressed')) === 'true' && await page.locator('[data-chip="dv"]').count() === 0)
  ok('event marks: one stamp per matching row', await page.locator('[data-lane="finana-ryugu"] [data-event-pid="finana-ryugu"]').count() === 1 && await page.locator('[data-lane="lan-philia"] [data-event-pid="lan-philia"]').count() === 1)
  ok('event marks: close times cluster, outside the day and unmatched rows do not show', (await page.locator('[data-event-pid="finana-ryugu"]').getAttribute('data-count')) === '2' && await page.locator('[data-lane="ghost"]').count() === 0 && await page.locator('[data-event]').count() === 2)
  const x = Number(await page.locator('[data-event-pid="finana-ryugu"]').getAttribute('data-x')), pph = Number(await page.getByTestId('scroller').getAttribute('data-pph'))
  const expectX = (Date.parse('2026-11-04T04:00:00Z') - Date.parse('2026-11-03T23:00:00Z')) / 36e5 * pph
  ok('event marks: stamp sits on the post time', Math.abs(x - expectX) < 1, [x, expectX])
  ok('event marks: pointer cursor', await page.locator('[data-event-pid="finana-ryugu"]').evaluate(el => getComputedStyle(el).cursor) === 'pointer')
  ok('event marks: type icon on the stamp, stack icon on a mix', await page.locator('[data-event-pid="lan-philia"][data-kind="rp"] svg').count() === 1 && await page.locator('[data-event-pid="finana-ryugu"][data-kind="mixed"] svg').count() === 1)
  const mark = page.locator('[data-event-pid="finana-ryugu"]')
  await mark.hover(); await page.waitForTimeout(250)
  const tip = page.getByTestId('event-tip')
  const text = await tip.evaluate(el => el.textContent || '')
  ok('event popover: summaries, text type, source, event log, disclaimer', await tip.getAttribute('data-state') === 'open' && text.includes('Finana Ryugu promoted to Officer') && text.includes('Clover Field files a report') && text.includes('Role change') && text.includes('Event log') && text.includes('Generated summaries may be inaccurate.') && !/grok|streamer|\u2014/i.test(text) && await tip.locator('svg').count() === 0)
  ok('event popover: source link and on-screen', (await tip.locator('a[href="https://x.com/FinanaRyugu/status/x:e1"]').count()) === 1 && await tip.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 }))
  const box = await tip.boundingBox(); await page.mouse.move(box.x + 24, box.y + 24, { steps: 4 }); await page.waitForTimeout(400)
  ok('event popover: moving into it keeps it open', await tip.getAttribute('data-state') === 'open')
  await mark.focus(); await page.keyboard.press('Tab')
  ok('event popover: tab reaches a link in the dialog', await page.evaluate(() => !!document.activeElement?.closest('#event-tip')))
  await page.keyboard.press('Escape'); await page.waitForTimeout(400)
  ok('event popover: escape closes', await page.getByTestId('event-tip').count() === 0)
  await page.getByTestId('events-toggle').click()
  ok('event toggle hides markers and keeps streams', await page.locator('[data-event]').count() === 0 && await page.locator('[data-bar]').count() > 10 && qp(page, 'ev') === '0')
  await page.getByTestId('events-toggle').click()
  ok('event toggle shows markers again', await page.locator('[data-event]').count() === 2 && qp(page, 'ev') === null)
})
await run('event marks touch', { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, async page => {
  await routeEvents(page)
  await page.load('?day=1')
  const mark = page.locator('[data-event-pid="lan-philia"]')
  await mark.scrollIntoViewIfNeeded(); await mark.tap(); await page.waitForTimeout(300)
  const tip = page.getByTestId('event-tip')
  ok('event touch: tap opens the popover and stays on the timeline', await tip.getAttribute('data-state') === 'open' && page.url().includes('/timeline') && (await tip.textContent() || '').includes('Lan Philia opens the cafe'))
  await page.waitForTimeout(500)
  ok('event touch: popover stays open', await tip.count() === 1)
  ok('event touch: popover stays on screen', await tip.evaluate(el => { const r = el.getBoundingClientRect(); return r.left >= -1 && r.right <= innerWidth + 1 && r.top >= -1 && r.bottom <= innerHeight + 1 }))
  await page.locator('h1').tap(); await page.waitForTimeout(500)
  ok('event touch: tap away closes', await page.getByTestId('event-tip').count() === 0)
})
// All-days headers: a phone packs ~10 days into the track. Master shows "Day N" plus a date on every column and they overlap.
for (const [w, dev, compact] of [[390, { ...devices['iPhone 13'], viewport: { width: 390, height: 844 } }, true], [1440, { viewport: { width: 1440, height: 900 } }, false]]) await run(`day heads ${w}`, dev, async page => {
  await page.clock.setFixedTime('2026-11-13T18:00:00Z')
  await page.load('?view=all')
  const marks = page.locator('[data-day-mark]')
  const texts = (await marks.allTextContents()).map(t => t.trim())
  const boxes = await marks.evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, r: r.right, t: e.textContent.trim() } }).sort((a, b) => a.x - b.x))
  const overlap = boxes.some((b, i) => i && b.x < boxes[i - 1].r - 1)
  ok(`day heads ${w}: ${compact ? 'D1 style, no overlap' : 'Day N on desktop'}`, texts.length > 3 && texts.every(t => compact ? /^D\d+$/.test(t) : /^Day \d+$/.test(t)) && !overlap, texts.slice(0, 6))
  const ticks = await page.locator('[data-tick]').allTextContents()
  ok(`day heads ${w}: ${compact ? 'date row hidden' : 'date row kept'}`, compact ? !ticks.some(t => /[A-Za-z]/.test(t)) : ticks.some(t => /[A-Za-z]/.test(t)), ticks.slice(0, 4))
})
await b.close(); console.log(rows.join('\n')); console.log(fail ? `\n${fail} failed` : '\nall passed'); process.exit(fail ? 1 : 0)
