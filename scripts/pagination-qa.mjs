// Pagination QA: page counts, search+filters, reset on filter change, deep links, back/forward, out-of-range, empty, 1440/390 overflow.
// URL=http://localhost:4173 node scripts/pagination-qa.mjs   (SHOTS=dir to save screenshots)
import { chromium } from 'playwright'; import fs from 'node:fs'
const BASE = (process.env.URL ?? 'http://localhost:4173').replace(/\/$/, ''), PER = 48
const ps = JSON.parse(fs.readFileSync(new URL('../src/data/districtv.json', import.meta.url))).participants
const live = !BASE.includes('localhost')
let all = ps
if (live) all = (await (await fetch(BASE + '/api/participants')).json()).participants
const N = all.length, NONE = 'Unaffiliated'
const norm = s => (s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
const b = await chromium.launch(); const rows = []; let fail = 0
const ok = (label, cond, extra = '') => { if (!cond) fail++; rows.push(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`) }
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); const page = await ctx.newPage()
const errs = []; page.on('pageerror', e => errs.push(e.message))
const cards = () => page.locator('[data-testid="list"] article').count()
const shown = async () => Number(await page.getByTestId('shown').getAttribute('data-count'))
const cur = async () => (await page.locator('[aria-current="page"]').count()) ? Number(await page.locator('[aria-current="page"]').getAttribute('data-page')) : null
const qp = () => new URL(page.url()).searchParams.get('page')
const lastPage = async () => { const n = await page.locator('[data-page]').evaluateAll(es => Math.max(...es.map(e => +e.dataset.page))); return n }
const first = () => page.locator('[data-testid="list"] article').first().getAttribute('data-vtuber')
const load = async (q = '') => { await page.goto(BASE + '/' + q, { waitUntil: 'networkidle' }); await page.locator('[data-testid="list"] article').first().waitFor({ timeout: 15000 }).catch(() => {}) }
const chip = (k, v) => page.locator(`[data-chip="${k}"][data-value="${v}"]`)

// 1. No filter
await load(); const P = Math.ceil(N / PER)
ok('no filter: 48 cards on page 1', await cards() === Math.min(PER, N), `${await cards()}`)
ok(`no filter: ${P} pages`, await lastPage() === P, `${await lastPage()}`)
ok('no range text', await page.getByTestId('range').count() === 0 && !/\d+\s*–\s*\d+\s+of\s+\d+/.test(await page.getByTestId('pager').innerText()))
for (const w of [1440, 390, 360]) { await page.setViewportSize({ width: w, height: 900 }); await page.waitForTimeout(150)
  const c = await page.getByTestId('pager').evaluate(n => { const p = n.getBoundingClientRect(), k = n.firstElementChild.getBoundingClientRect(); return [Math.abs((k.left - p.left) - (p.right - k.right)), document.documentElement.scrollWidth - innerWidth] })
  ok(`w${w}: pager centered, no overflow`, c[0] <= 2 && c[1] <= 1, c.join(' ')) }
await page.setViewportSize({ width: 1440, height: 900 })
ok('prev disabled on page 1', await page.getByRole('button', { name: 'Previous page' }).isDisabled())
const seen = new Set()
for (let i = 1; i <= P; i++) { if (i > 1) await page.getByRole('button', { name: 'Next page' }).click(); await page.waitForTimeout(150)
  const names = await page.locator('[data-testid="list"] article').evaluateAll(es => es.map(e => e.dataset.vtuber)); names.forEach(n => seen.add(n))
  ok(`page ${i}: url ?page and aria-current`, (await cur()) === i && (i === 1 ? qp() === null : qp() === String(i)), `cur=${await cur()} q=${qp()}`)
  ok(`page ${i}: card count`, names.length === Math.min(PER, N - (i - 1) * PER), `${names.length}`) }
ok('all pages together cover every participant once', seen.size === N, `${seen.size}/${N}`)
ok('next disabled on last page', await page.getByRole('button', { name: 'Next page' }).isDisabled())
await page.waitForTimeout(900); const st = await page.evaluate(() => [document.querySelector('[data-testid="list"]').parentElement.getBoundingClientRect().top, scrollY, innerHeight, document.documentElement.scrollHeight]); ok('scrolled to list top after page change', await page.evaluate(() => { const r = document.querySelector('[data-testid="list"]').parentElement.getBoundingClientRect(); const maxed = scrollY + innerHeight >= document.documentElement.scrollHeight - 2; return r.top > -20 && (r.top < 200 || maxed) }), st)

// 2. Reset to page 1 on filter change; search + filters combined
await load('?page=3'); ok('deep link ?page=3 opens page 3', await cur() === 3 && qp() === '3')
await chip('platform', 'Twitch').click(); await page.waitForTimeout(100)
const tw = all.filter(p => p.stream.platform === 'Twitch').length
ok('platform change resets to page 1', await cur() === 1 && qp() === null, `cur=${await cur()} q=${qp()}`)
ok('Twitch: totals reflect filtered set', await shown() === tw && await lastPage() === Math.ceil(tw / PER))
await page.locator('[data-page="2"]').click(); await page.waitForTimeout(100)
ok('Twitch page 2 card count', await cards() === Math.min(PER, tw - PER))
await page.getByPlaceholder(/Find a VTuber/).fill('a'); await page.waitForTimeout(150)
ok('search change resets to page 1', await cur() === 1 && qp() === null)
const twA = await shown(); ok('Twitch + "a": pages match filtered count', twA <= PER ? (await page.getByTestId('pager').count()) === 0 : (await lastPage()) === Math.ceil(twA / PER), `${twA}`)
await chip('agency', 'Indie').click(); await page.waitForTimeout(100)
const s3 = await shown(); ok('Twitch + "a" + Indie: cards = min(48, shown)', await cards() === Math.min(PER, s3) && s3 > 0, `${s3}`)
if (s3 > PER) { await page.locator('[data-page="2"]').click(); await page.waitForTimeout(100); ok('combined filter page 2', await cards() === Math.min(PER, s3 - PER)) }
await page.locator('[data-chip="role"]').click(); await page.waitForTimeout(100); ok('role toggle resets to page 1', (await cur()) === null || await cur() === 1); await page.locator('[data-chip="role"]').click()
await chip('platform', 'All').click(); await chip('agency', 'All').click(); await page.getByPlaceholder(/Find a VTuber/).fill('')
await page.waitForTimeout(100); ok('cleared: back to full set, page 1', await shown() === N && await cur() === 1)

// 3. Back/forward
await load(); await page.locator('[data-page="2"]').click(); await page.locator('[data-page="3"]').click(); await page.waitForTimeout(100)
const p3 = await first(); await page.goBack(); await page.waitForTimeout(200)
ok('back: page 2', await cur() === 2 && qp() === '2', `cur=${await cur()}`)
await page.goBack(); await page.waitForTimeout(200); ok('back: page 1', await cur() === 1 && qp() === null)
await page.goForward(); await page.goForward(); await page.waitForTimeout(200); ok('forward x2: page 3, same cards', await cur() === 3 && await first() === p3)

// 4. Out-of-range / junk
for (const [q, want] of [['?page=999', P], ['?page=0', 1], ['?page=-4', 1], ['?page=abc', 1], [`?page=${P}`, P], ['?page=2.7', 2]]) {
  await load(q); ok(`${q} -> page ${want}, URL canonical`, await cur() === want && qp() === (want === 1 ? null : String(want)), `cur=${await cur()} url=${qp()}`) }
await load('?page=999'); ok('?page=999 clamps URL to last page', qp() === String(P), `${qp()}`)

// 5. Empty result
await load('?page=2'); await page.getByPlaceholder(/Find a VTuber/).fill('zzzzqqqxx'); await page.waitForTimeout(150)
ok('empty: no cards, no pager, empty state shown', await cards() === 0 && await page.getByTestId('pager').count() === 0 && await page.getByText('No one matches').count() === 1)

// 6. Keyboard
await load(); await page.getByRole('button', { name: 'Page 2' }).focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(150)
ok('keyboard Enter on Page 2 works', await cur() === 2)
ok('pager buttons have aria labels', await page.locator('[data-testid="pager"] button:not([aria-label])').count() === 0)

// 7. Widths / overflow
for (const w of [1440, 390]) { const pg = await (await b.newContext({ viewport: { width: w, height: 900 } })).newPage()
  await pg.goto(BASE + '/?page=2', { waitUntil: 'networkidle' }); await pg.locator('[data-testid="pager"]').waitFor()
  const o = await pg.evaluate(() => { const nav = document.querySelector('[data-testid="pager"]').getBoundingClientRect(); return { doc: document.documentElement.scrollWidth, vw: innerWidth, navR: nav.right, btns: [...document.querySelectorAll('[data-testid="pager"] button')].every(b => b.getBoundingClientRect().right <= innerWidth) } })
  ok(`${w}px: no horizontal overflow, pager fits`, o.doc <= o.vw && o.navR <= o.vw && o.btns, JSON.stringify(o))
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await pg.locator('[data-testid="pager"]').scrollIntoViewIfNeeded(); await pg.screenshot({ path: `${process.env.SHOTS}/pagination-${w === 390 ? 'mobile' : 'desktop'}.png` })
    await pg.screenshot({ path: `${process.env.SHOTS}/pagination-${w === 390 ? 'mobile' : 'desktop'}-full.png`, fullPage: true }) } }
ok('no page errors', errs.length === 0, errs.join('; '))
await b.close(); console.log(rows.join('\n')); console.log(`\n${rows.length - fail}/${rows.length} passed against ${BASE}`); process.exit(fail ? 1 : 0)
