import { chromium } from 'playwright'; const b = await chromium.launch(); const B='https://districtv.danirukun.com'; const errs=[]
const p = await b.newPage({ viewport: { width: 400, height: 120 } }); p.on('pageerror',e=>errs.push(e.message))
for (const [n,bg,q] of [['dark','#111','?date=1'],['checker','conic-gradient(#ccc 25%,#fff 0 50%,#ccc 0 75%,#fff 0) 0 0/16px 16px',''],['light-checker','conic-gradient(#ccc 25%,#fff 0 50%,#ccc 0 75%,#fff 0) 0 0/16px 16px','?theme=light&h12=1&tz=America/Los_Angeles']]) {
  await p.goto(B+'/widget/clock'+q,{waitUntil:'networkidle'}); await p.addStyleTag({content:`html{background:${bg}!important}`}); await p.waitForTimeout(800)
  await p.screenshot({path:`shots/live/widget-${n}.png`}) }
const c = await b.newPage({ viewport: { width: 1000, height: 1000 } }); c.on('pageerror',e=>errs.push(e.message))
await c.goto(B+'/widget',{waitUntil:'networkidle'}); await c.getByText('1.5x').click(); await c.waitForTimeout(500)
console.log(await c.getAttribute('[data-testid=obs-drag]','href')); console.log(await c.textContent('[data-testid=widget-url]'))
await c.screenshot({path:'shots/live/widget-config.png',fullPage:true})
await c.goto(B,{waitUntil:'networkidle'}); console.log('footer link', await c.locator('a[href="/widget"]').count())
console.log(errs.join('\n')||'no errors'); await b.close()
