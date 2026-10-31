// Verifies every participant's avatar returns 200 image/webp from our own origin (default districtv.danirukun.com).
import fs from 'node:fs';
const base=process.argv[2]||'https://districtv.danirukun.com';
const ps=JSON.parse(fs.readFileSync('src/data/districtv.json','utf8')).participants;
const bad=[];const ext=ps.filter(p=>p.avatar&&!p.avatar.startsWith('/avatars/'));if(ext.length)bad.push(...ext.map(p=>'external: '+p.vtuber));
await Promise.all(ps.filter(p=>p.avatar?.startsWith('/avatars/')).map(async p=>{const r=await fetch(base+p.avatar);if(r.status!==200||!/webp/.test(r.headers.get('content-type')))bad.push(`${r.status} ${p.avatar}`)}));
console.log(`${ps.filter(p=>p.avatar).length} avatars checked at ${base}, ${ps.filter(p=>!p.avatar).length} initials fallback, ${bad.length} failures`);bad.forEach(b=>console.log(' ',b));process.exit(bad.length?1:0);
