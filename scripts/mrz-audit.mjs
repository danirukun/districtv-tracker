// Every passport MRZ line fits its card (no horizontal clipping) and names aren't repeated; checked at several widths.
import { chromium } from 'playwright'
const URL = process.env.URL ?? 'http://localhost:5173'
const b = await chromium.launch(); const rows = []; let fail = 0
for (const width of [1440, 1280, 1024, 768, 640, 390, 360]) {
  const p = await b.newPage({ viewport: { width, height: 900 } }); const errs = []
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()))
  await p.goto(URL, { waitUntil: 'networkidle' }); await p.waitForSelector('article .pp-mrz')
  const r = await p.$$eval('article', as => { const ws = as.map(a => a.getBoundingClientRect().width); const lines = as.flatMap(a => [...a.querySelectorAll('.pp-mrz > div')])
    const bad = lines.filter(l => l.scrollWidth > l.clientWidth + 0.5).map(l => l.textContent.slice(0, 30))
    const sizes = lines.map(l => parseFloat(getComputedStyle(l).fontSize))
    const dup = as.filter(a => { const dd = a.querySelector('dd'); const m = dd?.innerText.match(/^(.*)\n\((.*)\)$/); return m && m[1].trim().toLowerCase() === m[2].trim().toLowerCase() }).length
    return { cards: as.length, minCard: Math.round(Math.min(...ws)), maxCard: Math.round(Math.max(...ws)), lines: lines.length, overflow: bad.length, sample: bad[0] ?? '', minFont: Math.min(...sizes).toFixed(1), dupNames: dup } })
  const ok = r.overflow === 0 && r.dupNames === 0 && !errs.length; if (!ok) fail++
  rows.push({ width, ...r, errors: errs.length, ok })
  if (process.env.SHOTS) { const a = p.locator('article').first(); await a.scrollIntoViewIfNeeded(); await a.screenshot({ path: `shots/live/mrz-card-${width}.png` }) }
  await p.close()
}
await b.close(); console.table(rows); console.log(fail ? `${fail} FAILED` : 'mrz OK'); process.exit(fail ? 1 : 0)
