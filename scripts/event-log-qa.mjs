// Event log QA. URL=http://127.0.0.1:5173 SHOTS=/opt/cursor/artifacts/event-log node scripts/event-log-qa.mjs
import { chromium } from 'playwright'
import fs from 'node:fs'
const BASE = (process.env.URL ?? 'http://127.0.0.1:5173').replace(/\/$/, '')
const SHOTS = process.env.SHOTS ?? '/opt/cursor/artifacts/event-log'
fs.mkdirSync(SHOTS, { recursive: true })
const FINANA = 'https://x.com/FinanaRyugu/status/2118666175559106714'
const disclaimer = 'These cards are AI summaries of public posts about a roleplay event. Promotions, crimes, arrests and other plot points are story. They are not real-world reports or allegations.'
const attribution = 'Each summary names the model that wrote it and links to the public post or posts it summarizes.'
const finana = {
  id: 'x:2118666175559106714', kind: 'promotion', summary: 'Finana Ryugu promoted to Officer',
  subjects: [{ vtuber: 'Finana Ryugu', character: 'Clover Field', participantId: 'finana-ryugu' }],
  sources: [{ url: FINANA, postedAt: '2026-11-06T11:25:53Z', author: 'FinanaRyugu' }],
  postedAt: '2026-11-06T11:25:53Z', eventAtPrecision: 'post', model: 'Grok',
  note: 'Post time only. The post says Finana Ryugu is promoted to Officer. It does not give a separate time for the promotion.',
}
const fixture = i => {
  const n = String(2119000000000000000n + BigInt(i))
  const postedAt = `2026-11-0${i % 2 === 0 ? 5 : 4}T${String(23 - (i % 24)).padStart(2, '0')}:10:00Z`
  return {
    id: 'x:' + n, kind: 'event', summary: 'Layout fixture ' + String(i + 1).padStart(2, '0'),
    subjects: [{ vtuber: 'Example User', character: null, participantId: 'example-user' }],
    sources: [{ url: `https://x.com/ExampleUser/status/${n}`, postedAt, author: 'ExampleUser' }],
    postedAt, eventAtPrecision: 'post', model: 'Grok', note: 'Layout fixture. Not a published event.',
  }
}
const many = [finana, ...Array.from({ length: 24 }, (_, i) => fixture(i))].sort((a, b) => b.postedAt.localeCompare(a.postedAt))
const body = (entries, extra = {}, page = {}) => ({
  ok: true, disclaimer, attribution, timezone: 'UTC', degraded: false, lastSuccessAt: null,
  status: { lastAttemptAt: null, lastStatus: 'none', lastError: null, lastSuccessAt: null },
  page: { limit: 20, nextCursor: null, total: entries.length, ...page }, entries, ...extra,
})
let fail = 0
const ok = (l, c, x = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x !== '' ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : ''}`) }
const b = await chromium.launch()
const shot = async (page, name) => { await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }) }
const overflow = page => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
const noUpToDate = page => page.locator('body').innerText().then(t => !/up to date/i.test(t))

async function open(width, path, route) {
  const ctx = await b.newContext({ viewport: { width, height: width === 390 ? 844 : 1000 }, timezoneId: 'America/Los_Angeles', hasTouch: width === 390, isMobile: width === 390 })
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', e => errs.push(e.message))
  if (route) await route(page)
  await page.goto(BASE + path, { waitUntil: 'domcontentloaded' })
  return { ctx, page, errs }
}

for (const width of [1440, 1024, 390]) {
  const { ctx, page, errs } = await open(width, '/events')
  await page.getByTestId('event-entry').first().waitFor()
  const text = await page.locator('body').innerText()
  ok(`w${width}: nav current`, await page.locator('nav a[href="/events"][aria-current="page"]').count() === 1)
  ok(`w${width}: one accuracy line`, (await page.getByTestId('event-disclaimer').innerText()) === 'Generated summaries may be inaccurate.' && !/grok/i.test(text) && !text.includes('About these cards') && !text.includes('AI summary') && !text.includes('does not give a separate time'))
  ok(`w${width}: seed summary, character, and quiet source`, text.includes('Finana Ryugu promoted to Officer') && text.includes('Clover Field') && (await page.locator(`a[href="${FINANA}"]`).innerText()) === '@FinanaRyugu')
  ok(`w${width}: one posted time row`, text.includes('Posted 11:25 UTC') && text.includes('03:25') && text.includes('America/Los_Angeles') && text.includes('UTC-8') && !text.includes('Post time') && !text.includes('Local time'))
  ok(`w${width}: day group`, text.includes('6 Nov 2026 UTC'))
  ok(`w${width}: no successful check yet`, text.includes('No successful check is stored yet.'))
  ok(`w${width}: nav labels`, /event log/i.test(text) && /timeline/i.test(text) && /stream clock/i.test(text))
  ok(`w${width}: no up to date`, await noUpToDate(page))
  ok(`w${width}: no horizontal overflow`, !(await overflow(page)))
  ok(`w${width}: source is a quiet text link`, await page.locator(`a[href="${FINANA}"]`).evaluate(el => { const s = getComputedStyle(el); return s.cursor === 'pointer' && (s.backgroundColor === 'rgba(0, 0, 0, 0)' || s.backgroundColor === 'transparent') }))
  await shot(page, `events-seed-${width}`)
  await page.locator(`a[href="${FINANA}"]`).focus()
  ok(`w${width}: source can take focus`, await page.evaluate(() => document.activeElement?.getAttribute('href')) === FINANA)
  ok(`w${width}: no page errors`, !errs.length, errs.join('; '))
  await ctx.close()
}

{
  const { ctx, page, errs } = await open(1440, '/events', page => page.route('**/api/events*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(body([])) })))
  await page.getByTestId('event-empty').waitFor()
  ok('empty: copy', (await page.locator('body').innerText()).includes('No event log entries are stored.') && (await page.getByTestId('event-disclaimer').innerText()) === 'Generated summaries may be inaccurate.')
  ok('empty: no entries and no up to date', await page.getByTestId('event-entry').count() === 0 && await noUpToDate(page))
  ok('empty: no page errors', !errs.length, errs.join('; '))
  await shot(page, 'events-empty-1440')
  await ctx.close()
}
{
  const { ctx, page } = await open(390, '/events', page => page.route('**/api/events*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(body([])) })))
  await page.getByTestId('event-empty').waitFor()
  ok('empty 390: no overflow', !(await overflow(page)))
  await shot(page, 'events-empty-390')
  await ctx.close()
}
{
  const { ctx, page, errs } = await open(1440, '/events', page => page.route('**/api/events*', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'unavailable' }) })))
  await page.getByTestId('event-error').waitFor()
  const text = await page.locator('body').innerText()
  ok('error: alert copy', text.includes('could not be loaded') && text.includes('not a successful check'))
  ok('error: no entries', await page.getByTestId('event-entry').count() === 0 && await noUpToDate(page))
  ok('error: no page errors', !errs.length, errs.join('; '))
  await shot(page, 'events-error-1440')
  await ctx.close()
}
{
  const { ctx, page } = await open(390, '/events', page => page.route('**/api/events*', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'unavailable' }) })))
  await page.getByTestId('event-error').waitFor()
  ok('error 390: no overflow', !(await overflow(page)))
  await shot(page, 'events-error-390')
  await ctx.close()
}
{
  const failed = body([finana], {
    lastSuccessAt: '2026-11-07T13:00:00Z',
    status: { lastAttemptAt: '2026-11-07T15:00:00Z', lastStatus: 'failed', lastError: 'X search failed', lastSuccessAt: '2026-11-07T13:00:00Z' },
  })
  const { ctx, page } = await open(1440, '/events', page => page.route('**/api/events*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(failed) })))
  await page.getByTestId('event-failed').waitFor()
  const text = await page.locator('body').innerText()
  ok('failed: banner and preserved entry', text.includes('Latest check failed') && text.includes('X search failed') && text.includes('was not updated') && text.includes('Finana Ryugu promoted to Officer'))
  ok('failed: no up to date', await noUpToDate(page))
  await shot(page, 'events-failed-1440')
  await ctx.close()
}
{
  const success = body([finana], {
    lastSuccessAt: '2026-11-07T13:00:00Z',
    status: { lastAttemptAt: '2026-11-07T13:00:00Z', lastStatus: 'ok', lastError: null, lastSuccessAt: '2026-11-07T13:00:00Z' },
  })
  const { ctx, page } = await open(1024, '/events', page => page.route('**/api/events*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(success) })))
  await page.getByTestId('event-entry').waitFor()
  const text = await page.locator('body').innerText()
  ok('success: last check shown', text.includes('Last successful check:') && text.includes('13:00 UTC'))
  ok('success: no up to date', await noUpToDate(page))
  await shot(page, 'events-success-1024')
  await ctx.close()
}
{
  let release
  const gate = new Promise(r => { release = r })
  const { ctx, page } = await open(1440, '/events', page => page.route('**/api/events*', r => gate.then(() => r.fulfill({ contentType: 'application/json', body: JSON.stringify(body([finana])) }))))
  await page.getByTestId('event-loading').waitFor()
  await page.screenshot({ path: `${SHOTS}/events-loading-1440.png` })
  ok('loading: spinner before data', await page.getByTestId('event-entry').count() === 0)
  release()
  await page.getByTestId('event-entry').waitFor()
  await ctx.close()
}
{
  const first = many.slice(0, 20)
  const rest = many.slice(20)
  const { ctx, page } = await open(1440, '/events', page => page.route('**/api/events*', r => {
    const cursor = new URL(r.request().url()).searchParams.get('cursor')
    const entries = cursor ? rest : first
    return r.fulfill({ contentType: 'application/json', body: JSON.stringify(body(entries, {}, { nextCursor: cursor ? null : first.at(-1).id, total: many.length })) })
  }))
  await page.getByTestId('event-more').waitFor()
  ok('page: first 20 and load more', await page.getByTestId('event-entry').count() === 20)
  await page.getByTestId('event-more').scrollIntoViewIfNeeded()
  await shot(page, 'events-page-1440')
  await page.getByTestId('event-more').click()
  await page.getByTestId('event-entry').nth(20).waitFor()
  ok('page: load more appends', await page.getByTestId('event-entry').count() === many.length && await page.getByTestId('event-more').count() === 0)
  ok('page: no overflow', !(await overflow(page)))
  await shot(page, 'events-page-more-1440')
  await ctx.close()
}
{
  const first = many.slice(0, 20)
  const { ctx, page } = await open(390, '/events', page => page.route('**/api/events*', r => r.fulfill({ contentType: 'application/json', body: JSON.stringify(body(first, {}, { nextCursor: first.at(-1).id, total: many.length })) })))
  await page.getByTestId('event-more').waitFor()
  ok('page 390: no overflow', !(await overflow(page)))
  await page.getByTestId('event-more').scrollIntoViewIfNeeded()
  await shot(page, 'events-page-390')
  await ctx.close()
}
{
  const { ctx, page, errs } = await open(1440, '/', page => page.route('**/api/live*', r => r.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ updatedAt: new Date().toISOString(), stale: false, people: { 'Finana Ryugu': { platform: 'YouTube', status: 'live', title: 'DistrictV2 patrol', url: 'https://www.youtube.com/watch?v=abcdefghijk', viewers: 12 } } }),
  })))
  await page.getByTestId('live-now').waitFor()
  ok('home: live card still renders', await page.locator('[data-testid="live-now"] article[data-vtuber="Finana Ryugu"]').count() === 1)
  ok('home: no Officer occupation chip', await page.locator('[data-chip="occupation"][data-value="Officer"]').count() === 0)
  ok('home: Police chip remains', await page.locator('[data-chip="occupation"][data-value="Police"]').count() === 1)
  await page.getByPlaceholder('Find a VTuber, character or role').fill('Officer')
  await page.locator('article[data-vtuber="Finana Ryugu"][data-rank="Officer"]').first().waitFor()
  const card = page.locator('article[data-vtuber="Finana Ryugu"][data-rank="Officer"]').first()
  const cardText = (await card.innerText()).toLowerCase()
  ok('home: occupation keeps Police, rank, and call sign', cardText.includes('police') && cardText.includes('officer') && cardText.includes('999'), cardText.slice(0, 240))
  ok('home: no page errors', !errs.length, errs.join('; '))
  await card.screenshot({ path: `${SHOTS}/finana-card-1440.png` })
  await shot(page, 'home-officer-1440')
  await ctx.close()
}
{
  const { ctx, page } = await open(390, '/')
  await page.getByPlaceholder('Find a VTuber, character or role').waitFor()
  await page.getByPlaceholder('Find a VTuber, character or role').fill('Finana')
  const card = page.locator('article[data-vtuber="Finana Ryugu"][data-rank="Officer"]')
  await card.waitFor()
  const cardText = (await card.innerText()).toLowerCase()
  const wide = await overflow(page)
  ok('home 390: rank on card and no overflow', cardText.includes('officer') && cardText.includes('999') && !wide, { cardText: cardText.slice(0, 180), wide })
  await card.screenshot({ path: `${SHOTS}/finana-card-390.png` })
  await ctx.close()
}
{
  const hits = []
  const { ctx, page, errs } = await open(1440, '/timeline', page => page.route('**/api/streams*', r => { hits.push(r.request().url()); return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ streams: [] }) }) }))
  await page.locator('nav a[href="/timeline"][aria-current="page"]').waitFor()
  ok('timeline: still requests DistrictV only', hits.some(u => u.includes('/api/streams?dv=1')))
  ok('timeline: event log link present', await page.locator('nav a[href="/events"]').count() === 1)
  ok('timeline: no page errors', !errs.length, errs.join('; '))
  await ctx.close()
}

await b.close()
if (fail) { console.error(fail + ' failed'); process.exit(1) }
console.log('event log QA passed')
