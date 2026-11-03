// Widget QA: every clock option combo at the exact OBS layer size from the config page's drag link.
// Usage: node scripts/widget-qa.mjs [baseUrl]   (default: local vite preview on :4174)
import { chromium } from 'playwright'
import { spawn } from 'node:child_process'
import { mkdirSync } from 'node:fs'
let base = process.argv[2], srv
if (!base) { base = 'http://localhost:4174'; srv = spawn('npx', ['vite', 'preview', '--port', '4174', '--strictPort'], { stdio: 'ignore' }); await new Promise(r => setTimeout(r, 2500)) }
mkdirSync('shots/live', { recursive: true })
const legacy = o => { const q = new URLSearchParams(); if (o.tz && o.tz !== 'UTC') q.set('tz', o.tz); if (o.scale !== undefined && o.scale !== 1) q.set('scale', String(o.scale)); if (o.theme === 'light') q.set('theme', 'light'); if (!o.brand) q.set('brand', '0'); if (o.h12) q.set('h12', '1'); if (o.date) q.set('date', '1'); if (!o.day) q.set('day', '0'); return q.toString() }
const oldPath = o => { const q = new URLSearchParams(legacy(o)); const s = [...q].map(([k, v]) => `${k}-${encodeURIComponent(v.replace(/\//g, '~'))}`).join(','); return s ? '/' + s : '' }
// OBS OBSBasic::AddDropURL (frontend/widgets/OBSBasic_Dropfiles.cpp): removes layer-width/height/name/css query items, keeps the rest and the fragment.
const obsDrop = href => { const u = new URL(href); for (const k of ['layer-width', 'layer-height', 'layer-name', 'layer-css']) u.searchParams.delete(k); return u.toString() }
const combos = []
for (const scale of [0.75, 1, 1.5, 2]) for (const theme of ['dark', 'light']) for (const brand of [true, false]) for (const date of [false, true]) for (const day of [true, false]) for (const h12 of [false, true]) combos.push({ tz: 'UTC', scale, theme, brand, date, day, h12 })
for (const tz of ['America/Los_Angeles', 'America/Vancouver', 'America/Chicago', 'Asia/Tokyo', 'Europe/London']) for (const c of [{ scale: 1, theme: 'dark', brand: true, date: false, day: true, h12: false }, { scale: 2, theme: 'light', brand: true, date: true, day: true, h12: true }, { scale: 0.75, theme: 'dark', brand: false, date: true, day: false, h12: false }]) combos.push({ tz, ...c })
// garbage values should fall back to defaults (UTC, 1x)
const garbage = [{ q: 'tz=Mars/Base', exp: { tz: 'UTC', scale: 1 } }, { q: 'scale=99', exp: { tz: 'UTC', scale: 1 } }, { q: 'scale=abc', exp: { tz: 'UTC', scale: 1 } }, { q: 'scale=0.1&tz=', exp: { tz: 'UTC', scale: 1 } }]
const browser = await chromium.launch()
const fails = [], errs = []
let checks = 0
const ctx = await browser.newContext({ deviceScaleFactor: 1 })
const page = await ctx.newPage()
page.on('pageerror', e => errs.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/plausible/i.test(m.text())) errs.push(m.text()) })
async function cfg(o) {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`${base}/widget?${legacy(o)}`, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150)
  const href = await page.getAttribute('[data-testid=obs-drag]', 'href'); const url = await page.textContent('[data-testid=widget-url]')
  const u = new URL(href); return { href, url, w: +u.searchParams.get('layer-width'), h: +u.searchParams.get('layer-height') }
}
async function clock(url, w, h, o, label, shot) {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(url, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150)
  const r = await page.evaluate(() => { const c = document.querySelector('[data-testid=clock]').getBoundingClientRect(), d = document.documentElement, s = document.querySelector('[data-testid=sub]')
    const sr = s?.getBoundingClientRect()
    return { c: { l: c.left, t: c.top, r: c.right, b: c.bottom }, sw: d.scrollWidth, sh: d.scrollHeight, iw: innerWidth, ih: innerHeight, sub: sr ? { b: sr.bottom, r: sr.right, h: sr.height } : null, subText: s?.textContent ?? '', tz: document.querySelector('[data-testid=tz]').textContent, brand: !!document.querySelector('[data-testid=brand]'), ampm: !!document.querySelector('[data-testid=ampm]'), bg: getComputedStyle(document.querySelector('[data-testid=clock]')).backgroundColor, htmlBg: getComputedStyle(document.documentElement).backgroundColor, bodyBg: getComputedStyle(document.body).backgroundColor } })
  const f = m => { fails.push(`${label}: ${m}`) }; checks++
  if (r.c.l < 0 || r.c.t < 0 || r.c.r > w + 0.5 || r.c.b > h + 0.5) f(`clock outside viewport ${JSON.stringify(r.c)} vs ${w}x${h}`)
  if (r.sw > r.iw || r.sh > r.ih) f(`overflow scroll ${r.sw}x${r.sh} > ${r.iw}x${r.ih}`)
  const m = [r.c.l, r.c.t, w - r.c.r, h - r.c.b]; if (m.some(x => x > 24 || x < -0.5)) f(`margins ${m.map(x => x.toFixed(1))}`)
  const wantSub = o.day || o.date
  if (wantSub && (!r.sub || r.sub.h <= 0 || r.sub.b > r.c.b + 0.5 || r.sub.b > h)) f(`sub-line not visible ${JSON.stringify(r.sub)}`)
  if (!wantSub && r.sub) f('sub-line shown when disabled')
  if (o.day && !/PRE-EVENT|DAY \d+/i.test(r.subText) && Date.now() < Date.UTC(2026, 10, 16)) f(`day text missing "${r.subText}"`)
  if (o.date && !/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\b/i.test(r.subText)) f(`date missing "${r.subText}"`)
  if (r.brand !== o.brand) f('brand mismatch'); if (r.ampm !== o.h12) f('h12 mismatch')
  if ((o.tz === 'UTC') !== (r.tz === 'UTC')) f(`tz label ${r.tz}`)
  if (o.tz === 'America/Vancouver') { if (r.tz !== 'UTC-7') f(`BC label ${r.tz}`); const hh = await page.evaluate(() => document.querySelector('[data-testid=clock]').textContent); const want = (new Date().getUTCHours() + 17) % 24, w12 = want % 12 || 12; if (+(hh.replace(/^DV2/, '').match(/(\d{1,2}):\d\d/)?.[1] ?? -1) !== (o.h12 ? w12 : want)) f(`BC hour ${hh} want ${o.h12 ? w12 : want}`) }
  const dark = /21, 23, 43/.test(r.bg); if (dark !== (o.theme !== 'light')) f(`theme bg ${r.bg}`)
  if (!/rgba\(0, 0, 0, 0\)|transparent/.test(r.htmlBg + r.bodyBg) || !/rgba\(0, 0, 0, 0\)/.test(r.bodyBg)) f(`bg not transparent ${r.htmlBg} ${r.bodyBg}`)
  if (shot) await page.screenshot({ path: `shots/live/widget-qa-${shot}.png`, omitBackground: true })
}
for (const [i, o] of combos.entries()) {
  const { href, url, w, h } = await cfg(o)
  const label = JSON.stringify(o)
  const exp = `${base}/widget/clock${legacy(o) ? '?' + legacy(o) : ''}`
  if (url !== exp) fails.push(`${label}: copy url ${url} != ${exp}`)
  if (o.tz.includes('/') && !url.includes('tz=' + o.tz.replace('/', '%2F'))) fails.push(`${label}: tz not encoded ${url}`)
  if (!/layer-name=DistrictV%20Clock/.test(href)) fails.push(`${label}: layer-name encoding ${href}`)
  const dropped = obsDrop(href)
  if (dropped.split('#')[0] !== url) fails.push(`${label}: OBS-dropped ${dropped} != copy ${url}`)
  const shot = i === combos.findIndex(c => c.scale === 1 && c.theme === 'dark' && c.brand && !c.date && c.day && !c.h12) ? 'default-1x-dark' : (o.scale === 2 && o.date && o.day && o.brand && o.h12 && o.theme === 'dark' && o.tz === 'UTC') ? 'max-2x-date-day' : (o.scale === 0.75 && o.theme === 'light' && !o.brand && !o.date && !o.day) ? 'min-075-light-nobrand' : o.tz === 'Asia/Tokyo' && o.scale === 2 ? 'tokyo-2x-light' : null
  await clock(dropped, w, h, o, `obs-drop ${label}`, shot)
  await clock(`${base}/widget/clock${oldPath(o)}`, w, h, o, `legacy-path ${label}`)
  if (o.tz !== 'UTC' || i % 8 === 0) await clock(href.split('?')[0] + (href.includes('#') ? '#' + href.split('#')[1] : ''), w, h, o, `query-stripped-fragment ${label}`)
  if (o.tz !== 'UTC' || i % 8 === 0) { const alt = { ...o, scale: o.scale === 2 ? 1 : 2, theme: o.theme === 'light' ? 'dark' : 'light' }; await clock(`${base}/widget/clock${oldPath(alt)}?${new URLSearchParams({ tz: o.tz, scale: String(o.scale), theme: o.theme, brand: o.brand ? '1' : '0', h12: o.h12 ? '1' : '0', date: o.date ? '1' : '0', day: o.day ? '1' : '0' })}`, w, h, o, `mixed path+query ${label}`) }
}
for (const g of garbage) { checks++; await page.setViewportSize({ width: 800, height: 300 }); await page.goto(`${base}/widget/clock?${g.q}`, { waitUntil: 'networkidle' }); const tz = await page.textContent('[data-testid=tz]'); const z = await page.evaluate(() => getComputedStyle(document.querySelector('[data-testid=clock]').parentElement).zoom); if (tz !== 'UTC' || Math.abs(+z - 2) > 0.01) fails.push(`garbage ${g.q}: tz ${tz} zoom ${z}`)
  await page.goto(`${base}/widget/clock/${g.q.replace(/=/g, '-').replace(/&/g, ',')}`, { waitUntil: 'networkidle' }); const tz2 = await page.textContent('[data-testid=tz]'); if (tz2 !== 'UTC') fails.push(`garbage path ${g.q}: tz ${tz2}`) }
// config page preview at desktop and mobile
for (const vw of [1280, 390]) for (const scale of [0.75, 1, 1.5, 2]) { checks++
  await page.setViewportSize({ width: vw, height: 900 }); await page.goto(`${base}/widget?${legacy({ scale, brand: true, day: true, date: true, h12: true })}`, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await page.waitForTimeout(150)
  const r = await page.evaluate(() => { const p = document.querySelector('[data-testid=preview]').getBoundingClientRect(), c = document.querySelector('[data-testid=preview] [data-testid=clock]').getBoundingClientRect(), s = document.querySelector('[data-testid=preview] [data-testid=sub]').getBoundingClientRect(); return { p: [p.left, p.right, p.bottom], c: [c.left, c.right, c.bottom], s: s.bottom, sw: document.documentElement.scrollWidth, iw: innerWidth } })
  if (r.p[0] < 0 || r.p[1] > r.iw || r.sw > r.iw) fails.push(`preview ${vw} ${scale}x overflows page ${JSON.stringify(r)}`)
  if (r.c[1] > r.p[1] + 0.5 || r.c[2] > r.p[2] + 0.5 || r.s > r.p[2] + 0.5) fails.push(`preview ${vw} ${scale}x clipped ${JSON.stringify(r)}`)
  if (scale === 2) await page.screenshot({ path: `shots/live/widget-qa-config-${vw}.png`, fullPage: true }) }

// --- opacity + event-day checks (fixed clock so screenshots are deterministic)
const ref = process.env.REF_BASE // optional: pre-change deployment for the pixel-identical default check
const fixedAt = async (pg, t) => { await pg.clock.setFixedTime(new Date(t)) }
{ const c2 = await browser.newContext({ deviceScaleFactor: 1 }); const p2 = await c2.newPage()
  p2.on('pageerror', e => errs.push(String(e)))
  const T = Date.UTC(2026, 10, 3, 12, 34, 56)
  const snap = async (url, w = 572, h = 128) => { await fixedAt(p2, T); await p2.setViewportSize({ width: w, height: h }); await p2.goto(url, { waitUntil: 'networkidle' }); await p2.evaluate(() => document.fonts.ready); await p2.waitForTimeout(200); return p2.screenshot({ omitBackground: true }) }
  for (const theme of ['dark', 'light']) {
    const tq = theme === 'light' ? 'theme=light' : ''
    const def = await snap(`${base}/widget/clock?${tq}`)
    for (const v of ['1', '1.0', 'abc', '', '-', 'NaN']) { checks++; const b = await snap(`${base}/widget/clock?${[tq, 'opacity=' + v].filter(Boolean).join('&')}`); if (!b.equals(def)) fails.push(`opacity=${v} ${theme} not pixel-identical to default`) }
    if (ref) { checks++; const r0 = await snap(`${ref}/widget/clock?${tq}`); if (!r0.equals(def)) fails.push(`default ${theme} differs from reference ${ref}`) }
    const alpha = async () => p2.evaluate(() => { const c = document.querySelector('[data-testid=clock]'), cs = getComputedStyle(c), m = cs.backgroundColor.match(/rgba?\(([^)]+)\)/)[1].split(',').map(Number); return { a: m.length > 3 ? m[3] : 1, color: getComputedStyle(c.querySelector('[data-testid=tz]').parentElement.firstChild).color } })
    const base0 = theme === 'dark' ? 0.9 : 0.94
    for (const [v, want] of [[0.75, 0.75], [0.5, 0.5], [0.25, 0.25], [0, 0], [5, 1], [-2, 0], [0.333, 0.33]]) for (const via of ['query', 'fragment']) { checks++
      const url = via === 'query' ? `${base}/widget/clock?${[tq, 'opacity=' + v].filter(Boolean).join('&')}` : `${base}/widget/clock${tq ? '?' + tq : ''}#opacity=${v}`
      const shot = await snap(url); const r = await alpha()
      if (Math.abs(r.a - base0 * want) > 0.01) fails.push(`opacity ${v} via ${via} ${theme}: bg alpha ${r.a} want ${base0 * want}`)
      if (/rgba/.test(r.color)) fails.push(`opacity ${v} ${theme}: text not opaque ${r.color}`)
      if (v === 0.5 && via === 'query') (await import('node:fs')).writeFileSync(`shots/live/widget-qa-opacity50-${theme}.png`, shot) }
    // legacy path links stay unaffected and query opacity layers over them
    checks++; const lp = await snap(`${base}/widget/clock/scale-1${theme === 'light' ? ',theme-light' : ''}`); if (!lp.equals(def)) fails.push(`legacy path ${theme} changed`)
  }
  // config page: chip sets URL param, default omitted, drag link carries it in query and fragment
  checks++; await p2.setViewportSize({ width: 1280, height: 900 }); await p2.goto(`${base}/widget`, { waitUntil: 'networkidle' })
  if (/opacity/.test(await p2.textContent('[data-testid=widget-url]'))) fails.push('default opacity leaked into URL')
  await p2.click('[data-testid=opacity] button:has-text("50%")'); const u5 = await p2.textContent('[data-testid=widget-url]'), d5 = await p2.getAttribute('[data-testid=obs-drag]', 'href')
  if (!u5.endsWith('/widget/clock?opacity=0.5')) fails.push(`config url ${u5}`); if (!/\?opacity=0\.5&layer-name/.test(d5) || !d5.endsWith('#opacity=0.5')) fails.push(`drag href ${d5}`)
  await p2.screenshot({ path: 'shots/live/widget-qa-config-opacity.png', fullPage: true })
  const xs = await p2.evaluate(() => [...document.querySelectorAll('.grid.gap-3.text-sm > div')].map(d => [d.children[0].getBoundingClientRect().left, d.children[1].getBoundingClientRect().left]))
  if (new Set(xs.map(x => x[0])).size !== 1 || new Set(xs.map(x => x[1])).size !== 1) fails.push(`config rows misaligned ${JSON.stringify(xs)}`)
  // event day label
  for (const [t, want] of [[Date.UTC(2026, 10, 3, 22, 59, 59), 'PRE-EVENT'], [Date.UTC(2026, 10, 3, 23, 0, 1), 'DAY 1'], [Date.UTC(2026, 10, 4, 22, 59, 59), 'DAY 1'], [Date.UTC(2026, 10, 4, 23, 0, 1), 'DAY 2'], [Date.UTC(2026, 10, 14, 23, 0, 1), 'DAY 12'], [Date.UTC(2026, 10, 15, 7, 59, 59), 'DAY 12'], [Date.UTC(2026, 10, 15, 8, 0, 1), null], [Date.UTC(2026, 10, 15, 22, 0), null]]) { checks++
    await fixedAt(p2, t); await p2.setViewportSize({ width: 572, height: 156 }); await p2.goto(`${base}/widget/clock`, { waitUntil: 'networkidle' })
    const sub = await p2.evaluate(() => document.querySelector('[data-testid=sub]')?.textContent?.toUpperCase() ?? null)
    if (sub !== want) fails.push(`day label at ${new Date(t).toISOString()}: ${sub} want ${want}`) }
  await c2.close() }
await browser.close(); srv?.kill()
if (errs.length) fails.push(...[...new Set(errs)].map(e => `console: ${e}`))
console.log(`widget QA ${base}: ${combos.length} combos (obs-drop, legacy path, plus query-stripped and mixed on a subset) + ${garbage.length} garbage + 8 preview = ${checks} checks, ${fails.length} failures`)
if (fails.length) { console.log(fails.slice(0, 40).join('\n')); process.exit(1) }
