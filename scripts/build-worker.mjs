// Avatars (public/avatars) are served from the KV binding AV (namespace districtv-avatars), not inlined.
// Bundles dist/ into one self-contained Worker (dist-worker/worker.js) for upload via the Cloudflare API.
import fs from 'node:fs'; import path from 'node:path'
const files = {}, T = {}, types = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' }
const walk = d => fs.readdirSync(d).forEach(f => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) return f === 'avatars' ? null : walk(p); const k = '/' + path.relative('dist', p); files[k] = fs.readFileSync(p).toString('base64'); T[k] = types[path.extname(k)] ?? 'application/octet-stream' })
walk('dist'); fs.mkdirSync('dist-worker', { recursive: true })
fs.writeFileSync('dist-worker/worker.js', `const F=${JSON.stringify(files)};const T=${JSON.stringify(T)};const bin=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));const C={};export default{async fetch(r,env){let p=new URL(r.url).pathname;if(p.startsWith("/avatars/")){const v=await env.AV.get(p,"arrayBuffer");return v?new Response(v,{headers:{"content-type":"image/webp","cache-control":"public, max-age=86400"}}):new Response("not found",{status:404})}if(!F[p])p="/index.html";const b=C[p]??=bin(F[p]);return new Response(b,{headers:{"content-type":T[p],"cache-control":p.startsWith("/assets/")?"public, max-age=31536000, immutable":"public, max-age=300"}})}}`)
console.log('wrote dist-worker/worker.js')
