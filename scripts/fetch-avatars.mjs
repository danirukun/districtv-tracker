// Downloads one avatar per participant at build time and stores it as public/avatars/<slug>.webp.
// Priority: wiki image > Twitch avatar > YouTube og:image > X profile image (scripts/data/x-avatars.json, read once via the X API).
import fs from 'node:fs';import sharp from 'sharp';
const F='src/data/districtv.json';const d=JSON.parse(fs.readFileSync(F,'utf8'));
const X=JSON.parse(fs.readFileSync('scripts/data/x-avatars.json','utf8'));
fs.mkdirSync('public/avatars',{recursive:true});
const slug=s=>s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')||'p';
const get=async(u,t=15000)=>{const r=await fetch(u,{signal:AbortSignal.timeout(t),headers:{'user-agent':'districtv-tracker/1.0'}});if(!r.ok)throw new Error(r.status);return r};
async function wiki(p){if(!p.reference)return null;const title=p.reference.replace(/^.*\/wiki\//,'');if(title===p.reference)return null;
  const j=await(await get(`https://nijien.miraheze.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=original&format=json`)).json();
  return Object.values(j.query.pages)[0]?.original?.source||null}
async function twitch(p){if(p.stream?.platform!=='Twitch')return null;const login=p.stream.url.split('/').pop();
  const t=(await(await get('https://decapi.me/twitch/avatar/'+login)).text()).trim();return /^https:\/\//.test(t)?t:null}
async function youtube(p){if(p.stream?.platform!=='YouTube'||!/youtube\.com\/(@|channel)/.test(p.stream.url||''))return null;
  const h=await(await get(p.stream.url)).text();return (h.match(/<meta property="og:image" content="([^"]+)"/)||[])[1]||null}
async function x(p){const h=p.x?.split('/').pop().toLowerCase();return X[h]||null}
const used=new Set();const cov={};const none=[];
for(const p of d.participants){let s=slug(p.vtuber);while(used.has(s))s+='-2';used.add(s);
  p.avatar=null;p.avatarSource=null;
  for(const [name,fn] of [['wiki',wiki],['twitch',twitch],['youtube',youtube],['x',x]]){
    try{const u=await fn(p);if(!u)continue;const buf=Buffer.from(await(await get(u)).arrayBuffer());
      await sharp(buf).resize(256,256,{fit:'cover'}).webp({quality:72}).toFile(`public/avatars/${s}.webp`);
      p.avatar=`/avatars/${s}.webp`;p.avatarSource={type:name,url:u};cov[name]=(cov[name]||0)+1;break}catch(e){}}
  if(!p.avatar&&fs.existsSync(`public/avatars/${s}.webp`)){p.avatar=`/avatars/${s}.webp`;p.avatarSource={type:"cached"}}
  if(!p.avatar)none.push(p.vtuber)}
fs.writeFileSync(F,JSON.stringify(d,null,2));console.log(cov,'none:',none);
