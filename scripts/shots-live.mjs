import { chromium } from 'playwright'; import fs from 'node:fs'
fs.mkdirSync('shots/live', { recursive: true }); const b = await chromium.launch(); const errs = []
for (const [w, h] of [[1440, 900], [390, 844]]) { const p = await b.newPage({ viewport: { width: w, height: h } })
  p.on('console', m => m.type() === 'error' && errs.push(`${w}: ${m.text()}`)); p.on('pageerror', e => errs.push(`${w}: ${e.message}`))
  await p.goto(process.env.URL ?? 'http://localhost:5173', { waitUntil: 'networkidle' }); await p.waitForTimeout(1500)
  await p.screenshot({ path: `shots/live/${w}x${h}.png` }); await p.screenshot({ path: `shots/live/${w}x${h}-full.png`, fullPage: true }) }
await b.close(); console.log(errs.length ? errs.join('\n') : 'no console errors')
