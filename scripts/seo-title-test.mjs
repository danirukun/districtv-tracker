// Crawler-visible site name, plus route titles after JavaScript runs.
// node scripts/seo-title-test.mjs
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { chromium } from 'playwright'
import { siteName } from '../src/site.ts'

const NAME = 'District V Tracker'
let fail = 0
const ok = (label, cond, extra = '') => {
  if (!cond) fail++
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${extra ? '  ' + extra : ''}`)
}

const meta = (html, attr, key) => {
  const re = new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`)
  return html.match(re)?.[1] ?? ''
}
const checkHtml = (file) => {
  const html = fs.readFileSync(file, 'utf8')
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1] ?? ''
  const ld = html.match(/<script type="application\/ld\+json">([^<]*)<\/script>/)?.[1]
  let site
  try { site = JSON.parse(ld) } catch { site = null }
  ok(`${file} title`, title === NAME, title)
  ok(`${file} application-name`, meta(html, 'name', 'application-name') === NAME)
  ok(`${file} og:site_name`, meta(html, 'property', 'og:site_name') === NAME)
  ok(`${file} og:title`, meta(html, 'property', 'og:title') === NAME)
  ok(`${file} twitter:title`, meta(html, 'name', 'twitter:title') === NAME)
  ok(`${file} twitter creator kept`, meta(html, 'name', 'twitter:creator') === '@danirukun')
  ok(`${file} WebSite name`, site?.['@type'] === 'WebSite' && site.name === NAME && site.url === 'https://districtv.danirukun.com/')
  ok(`${file} count text unchanged`, html.includes('278 VTubers'))
}

ok('site constant', siteName === NAME, siteName)
const titles = {
  'src/main.tsx': "document.title = siteName",
  'src/EventLog.tsx': "document.title = pageTitle('Event log')",
  'src/Timeline.tsx': "document.title = pageTitle('Timeline')",
  'src/Privacy.tsx': "document.title = pageTitle('Privacy')",
  'src/Widget.tsx': "document.title = pageTitle('Stream clock')",
}
for (const [file, needle] of Object.entries(titles)) ok(`${file} sets its title`, fs.readFileSync(file, 'utf8').includes(needle))
ok('clock title stays route specific', fs.readFileSync('src/Widget.tsx', 'utf8').includes("document.title = 'DistrictV Clock'"))
ok('home screen does not set its own title', !fs.readFileSync('src/App.tsx', 'utf8').includes('document.title'))

checkHtml('index.html')
console.log('building crawler HTML')
await new Promise((resolve, reject) => {
  const child = spawn('npx', ['vite', 'build'], { stdio: 'inherit' })
  child.on('exit', code => code === 0 ? resolve() : reject(new Error('vite build ' + code)))
})
checkHtml('dist/index.html')

const port = 5199
const preview = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
const ready = await new Promise((resolve) => {
  const start = Date.now()
  const tick = () => fetch(`http://127.0.0.1:${port}/`).then(r => resolve(r.ok)).catch(() => Date.now() - start > 20000 ? resolve(false) : setTimeout(tick, 200))
  setTimeout(tick, 200)
})
ok('preview started', ready)
if (ready) {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  const expectTitle = async (path, title) => {
    await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: 'networkidle' })
    await page.waitForFunction(t => document.title === t, title, { timeout: 5000 }).catch(() => {})
    ok(`${path} document title`, await page.title() === title, await page.title())
  }
  await expectTitle('/', NAME)
  await expectTitle('/events', 'Event log | ' + NAME)
  await expectTitle('/timeline', 'Timeline | ' + NAME)
  await expectTitle('/privacy', 'Privacy | ' + NAME)
  await expectTitle('/widget', 'Stream clock | ' + NAME)
  await expectTitle('/widget/clock', 'DistrictV Clock')
  await expectTitle('/', NAME)
  await browser.close()
}
preview.kill('SIGTERM')
if (fail) { console.error(fail + ' failed'); process.exit(1) }
console.log('seo title tests passed')
