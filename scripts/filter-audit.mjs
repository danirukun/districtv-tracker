// Clicks every filter chip (and platform×agency combos, role, search) and checks results against the JSON.
// URL=http://localhost:5173 node scripts/filter-audit.mjs
import { chromium } from 'playwright'; import fs from 'node:fs'
const ps = JSON.parse(fs.readFileSync(new URL('../src/data/districtv.json', import.meta.url))).participants
const NONE = 'Unaffiliated', grp = p => p.group ?? NONE
const want = (pf, g, role) => ps.filter(p => (pf === 'All' || p.stream.platform === pf) && (g === 'All' || grp(p) === g) && (!role || p.role)).length
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: Number(process.env.W ?? 1440), height: 900 } })
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => m.type() === 'error' && errs.push(m.text()))
await page.goto(process.env.URL ?? 'http://localhost:5173', { waitUntil: 'networkidle' })
const shown = async () => Number(await page.getByTestId('shown').getAttribute('data-count'))
const cards = () => page.locator('article').count()
const chip = (kind, v) => page.locator(`[data-chip="${kind}"][data-value="${v}"]`)
const plats = await page.locator('[data-chip="platform"]').evaluateAll(es => es.map(e => e.dataset.value))
const ags = await page.locator('[data-chip="agency"]').evaluateAll(es => es.map(e => e.dataset.value))
const rows = []; let fail = 0
const check = async (label, exp) => { const s = await shown(), c = await cards(); const ok = s === exp && c === Math.min(exp, 48); if (!ok) fail++; rows.push({ label, expected: exp, shown: s, cards: c, ok }) }
for (const pf of plats) { await chip('platform', pf).click(); for (const g of ags) { await chip('agency', g).click(); await check(`${pf} × ${g}`, want(pf, g, false)) } }
await chip('platform', 'All').click(); await chip('agency', 'All').click()
await page.locator('[data-chip="role"]').click(); await check('Has known role', want('All', 'All', true))
await chip('agency', 'NIJISANJI').click(); await check('Has known role × NIJISANJI', want('All', 'NIJISANJI', true))
await page.locator('[data-chip="role"]').click(); await chip('agency', 'All').click()
// Nijisanji EN members from the wiki must appear under the NIJISANJI chip
await chip('agency', 'NIJISANJI').click()
for (const n of ['Luca Kaneshiro', 'Vox Akuma', 'Elira Pendora', 'Finana Ryugu', 'Yu Q. Wilson']) { const ok = await page.locator('article', { hasText: new RegExp(n, 'i') }).count() === 1; if (!ok) fail++; rows.push({ label: `NIJISANJI contains ${n}`, ok }) }
await chip('agency', 'All').click()
const occs = [...new Set(ps.map(p => p.role).filter(Boolean))]
const wantO = (o, g) => ps.filter(p => p.role === o && (g === 'All' || grp(p) === g)).length
const shownOccs = await page.locator('[data-chip="occupation"]').evaluateAll(es => es.map(e => e.dataset.value).filter(v => v !== 'All'))
{ const ok = shownOccs.length === occs.length && occs.every(o => shownOccs.includes(o)); if (!ok) fail++; rows.push({ label: 'role chips = distinct roles', expected: occs.length, shown: shownOccs.length, ok }) }
for (const o of occs) { await chip('occupation', o).click(); await check(`role ${o}`, wantO(o, 'All'))
  for (const g of ags.filter(g => g !== 'All' && ps.some(p => p.role === o && grp(p) === g))) { await chip('agency', g).click(); await check(`role ${o} × ${g}`, wantO(o, g)) }
  await chip('agency', 'All').click() }
await chip('occupation', 'Police').click(); await page.getByPlaceholder(/Find a VTuber/).fill('zzzz-nobody'); await check('role Police × search none', 0); await page.getByPlaceholder(/Find a VTuber/).fill('')
await chip('occupation', 'All').click(); await check('role All', ps.length)
const box = page.getByPlaceholder(/Find a VTuber/)
for (const [q, min] of [['nijisanji', 10], ['NIJISANJI EN', 6], ['Nijisanji', 10], ['luca', 1], ['Vox', 1], ['police', 3], ['zzzz-nobody', 0]]) {
  await box.fill(q); const s = await shown(); const ok = min === 0 ? s === 0 : s >= min; if (!ok) fail++; rows.push({ label: `search "${q}"`, expected: min ? `>=${min}` : 0, shown: s, ok }) }
await box.fill('zzzz'); const clear = page.getByRole('button', { name: 'Clear filters' }); const cOk = await clear.isVisible(); await clear.click(); const after = await shown()
rows.push({ label: 'empty state Clear filters', ok: cOk && after === ps.length, shown: after }); if (!(cOk && after === ps.length)) fail++
await b.close()
console.table(rows.filter(r => !r.ok || !r.label.includes(' × ') || r.expected > 0))
console.log(`${rows.length} checks, ${fail} failed, console errors: ${errs.length}`); if (errs.length) console.log(errs)
process.exit(fail || errs.length ? 1 : 0)
