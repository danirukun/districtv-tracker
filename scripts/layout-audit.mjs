// No horizontal overflow at phone widths, in Chromium and WebKit (iPhone emulation).
// URL=... node scripts/layout-audit.mjs   (screenshots -> shots/layout/)
import { chromium, webkit, devices } from 'playwright'; import fs from 'node:fs'
const URL = process.env.URL ?? 'http://localhost:5173'; fs.mkdirSync('shots/layout', { recursive: true })
let fail = 0; const rows = []
for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
  let b; try { b = await type.launch() } catch (e) { rows.push({ engine: name, width: '-', ok: 'SKIPPED', note: e.message.split('\n').find(l => /Missing|missing/.test(l))?.trim() ?? e.message.slice(0, 120) }); if (process.env.REQUIRE_WEBKIT) fail++; continue }
  for (const width of [375, 390, 430]) {
    const ctx = await b.newContext({ ...devices['iPhone 13'], ...(name === 'chromium' ? { defaultBrowserType: undefined } : {}), viewport: { width, height: 844 } })
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message))
    await p.goto(URL, { waitUntil: 'networkidle' })
    const measure = () => p.evaluate(() => { const W = innerWidth; return { W, sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth,
      offenders: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); if (r.right <= W + 1 && r.left >= -1) return false; for (let a = e.parentElement; a; a = a.parentElement) { const s = getComputedStyle(a); if (/auto|scroll|hidden|clip/.test(s.overflowX) && a !== document.body && a !== document.documentElement) return false } return true }).slice(0, 5).map(e => `${e.tagName}.${String(e.className).slice(0, 40)}`) } })
    const m1 = await measure()
    await p.getByPlaceholder(/Find a VTuber/).focus(); const fs16 = await p.getByPlaceholder(/Find a VTuber/).evaluate(e => parseFloat(getComputedStyle(e).fontSize))
    await p.locator('[data-chip="agency"][data-value="First Stage Production"]').click(); const m2 = await measure()
    await p.screenshot({ path: `shots/layout/${name}-${width}.png` })
    const ok = m1.sw <= m1.W && m1.bw <= m1.W && m2.sw <= m2.W && !m1.offenders.length && fs16 >= 16 && !errs.length
    if (!ok) fail++
    rows.push({ engine: name, width, scrollWidth: m1.sw, afterFilter: m2.sw, inputFont: fs16, offenders: m1.offenders.join(', '), errors: errs.length, ok })
    await ctx.close()
  }
  await b.close()
}
console.table(rows); console.log(fail ? `${fail} FAILED` : 'layout OK'); process.exit(fail ? 1 : 0)
