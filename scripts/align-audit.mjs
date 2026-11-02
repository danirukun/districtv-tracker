// Every chip row's first chip starts on the same x, at scroll start and after scrolling (chevrons overlay, no layout space).
import { chromium } from 'playwright'
const URL = process.env.URL ?? 'http://localhost:5173'
const b = await chromium.launch(); const rows = []; let fail = 0
for (const width of [1440, 1024, 390]) {
  const p = await b.newPage({ viewport: { width, height: 900 } }); const errs = []
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()))
  await p.goto(URL, { waitUntil: 'networkidle' }); await p.waitForSelector('article'); await p.waitForFunction(() => document.querySelectorAll('[data-row]').length >= 3)
  const firsts = () => p.$$eval('[data-row]', rs => rs.map(r => Math.round(r.querySelector('.chip-row > *').getBoundingClientRect().left)))
  const lefts = () => p.$$eval('[data-row]', rs => rs.map(r => Math.round(r.querySelector('.chip-row').getBoundingClientRect().left)))
  const start = await firsts(), x = start[0]
  for (const r of await p.$$('[data-row]')) { const c = await r.$('[data-chev=right]'); if (!(await c.isDisabled())) await c.click() }
  await p.waitForTimeout(800)
  const scrolled = await lefts(), leftChev = await p.$$eval('[data-row] [data-chev=left]', bs => bs.map(b => Math.round(b.getBoundingClientRect().left)))
  for (const r of await p.$$('[data-row]')) { const c = await r.$('[data-chev=left]'); if (!(await c.isDisabled())) await c.click() }
  await p.waitForTimeout(800)
  const back = await firsts()
  const ok = [...start, ...scrolled, ...leftChev, ...back].every(v => v === x) && !errs.length
  if (!ok) fail++
  rows.push({ width, x, start: start.join(','), scrolledRowLeft: scrolled.join(','), leftChevron: leftChev.join(','), back: back.join(','), errors: errs.length, ok })
  if (process.env.SHOTS) await p.screenshot({ path: `shots/live/align-${width}.png`, clip: { x: 0, y: 0, width, height: Math.min(900, 620) } })
  await p.close()
}
await b.close(); console.table(rows); console.log(fail ? `${fail} FAILED` : 'align OK'); process.exit(fail ? 1 : 0)
