import { chromium } from 'playwright'
const B=process.env.URL, b=await chromium.launch()
for (const w of [1440,390]) { const p=await b.newPage({viewport:{width:w,height:900}}); const errs=[]; p.on('pageerror',e=>errs.push(e.message)); const r=await p.goto(B+'/privacy',{waitUntil:'networkidle'})
 const ov=await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth); const xs=await p.$$eval('main section',s=>[...new Set(s.map(e=>Math.round(e.getBoundingClientRect().left)))])
 await p.screenshot({path:`shots/privacy/privacy-${w}${process.env.TAG||''}.png`,fullPage:true}); console.log(w,r.status(),'overflow',ov,'rowLefts',xs,'errs',errs.length, await p.locator('footer a[href="/privacy"]').count()) }
const p=await b.newPage(); await p.goto(B+'/',{waitUntil:'networkidle'}); console.log('footer link', await p.locator('footer a[href="/privacy"]').count()); await b.close()
