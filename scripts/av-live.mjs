import { chromium } from 'playwright';const b=await chromium.launch();
for(const w of [1440,390]){const p=await b.newPage({viewport:{width:w,height:900}});const ext=new Set();p.on('request',r=>{const u=new URL(r.url());if(r.resourceType()==='image'&&!u.host.includes('danirukun'))ext.add(u.host)});
await p.goto('https://districtv.danirukun.com',{waitUntil:'networkidle'});await p.evaluate(async()=>{for(let y=0;y<document.body.scrollHeight;y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,120))}});await p.waitForTimeout(800);
const s=await p.evaluate(()=>{const i=[...document.querySelectorAll('img[src*="/avatars/"]')];return{n:i.length,broken:i.filter(x=>x.complete&&x.naturalWidth===0).length,ow:document.documentElement.scrollWidth>innerWidth}});
await p.evaluate(()=>scrollTo(0,document.querySelector('.passport')?.getBoundingClientRect().top+scrollY-20));await p.waitForTimeout(400);await p.screenshot({path:`shots/live/avatars-${w}.png`});console.log(w,s,[...ext])}
await b.close();
