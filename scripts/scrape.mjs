// Re-scrape District V S2 data: node scripts/scrape.mjs
import fs from 'node:fs';
const WIKI='https://nijien.miraheze.org/w/index.php?title=District_V/Characters/Season_2&action=raw';
const SHEET='https://docs.google.com/spreadsheets/d/1Rm9lV5bYBLBk70mRUaKgA9apNxHdJlEOc_6tvAVwgOs/export?format=csv';
const wiki=await (await fetch(WIKI)).text(), csv=await (await fetch(SHEET)).text();
const norm=s=>(s||'').toLowerCase().split('/')[0].replace(/[^a-z0-9]/g,'');
function parseCSV(t){const rows=[];let r=[],f='',q=false;for(let i=0;i<t.length;i++){const c=t[i];if(q){if(c=='"'&&t[i+1]=='"'){f+='"';i++}else if(c=='"')q=false;else f+=c}else if(c=='"')q=true;else if(c==','){r.push(f);f=''}else if(c=='\n'){r.push(f);rows.push(r);r=[];f=''}else if(c!='\r')f+=c}if(f||r.length){r.push(f);rows.push(r)}return rows}
// Strip emoji / pictographic symbols from scraped text so the UI never renders them
const EMOJI=/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{FE0F}\u{200D}]/gu;
const clean=s=>(s||'').replace(EMOJI,' ').replace(/\s+/g,' ').trim()||null;
function link(s){s=clean(s)||'';let m;
  if(m=s.match(/https?:\/\/\S+/))return{label:s,url:m[0],platform:/twitch/.test(m[0])?'Twitch':/youtu/.test(m[0])?'YouTube':'Other',linkSource:'sheet'};
  if(m=s.match(/^(\S+) - (?:Live on )?Twitch$/))return{label:s,url:'https://www.twitch.tv/'+m[1],platform:'Twitch',linkSource:'derived from Twitch channel name'};
  if(/- YouTube$/.test(s))return{label:s.replace(/ - YouTube$/,''),url:null,platform:'YouTube',linkSource:'unknown (sheet gives channel title only)'};
  return{label:s||null,url:null,platform:s?'Other':'Unknown',linkSource:'unknown'}}
const rows=parseCSV(csv);const hi=rows.findIndex(r=>r[0]==='VTuber');
// Map columns by header name: the sheet gained a "Faction" column, which shifted Channel/Twitter by one.
const H=rows[hi].map(h=>h.trim().toLowerCase()),col=(re,d)=>{const i=H.findIndex(h=>re.test(h));return i<0?d:i};
const cCh=col(/^rp name/,1),cStream=col(/^channel/,2),cX=col(/^(twitter|x)\b/,3);
// X must be a real x.com/twitter.com profile link or @handle; anything else (channel titles, Twitch/YouTube links) is dropped.
const xUrl=s=>{s=clean(s)||'';let m=s.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:#!\/)?@?([A-Za-z0-9_]{1,15})(?:[/?#].*)?$/)||s.match(/^@([A-Za-z0-9_]{1,15})$/);
  return m&&!/^(home|search|intent|i|share|hashtag)$/i.test(m[1])?'https://x.com/'+m[1]:null};
const people=rows.slice(hi+1).filter(r=>clean(r[0])).map(r=>({vtuber:clean(r[0]),character:clean(r[cCh]),stream:link(r[cStream]),x:xUrl(r[cX]),group:null,role:null,callSign:null,reference:null,sources:['sheet'],conflicts:[]}));
// wiki tables
const strip=s=>s.replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g,'$1').replace(/\[(https?:\S+) ([^\]]+)\]/g,'$2').replace(/<br>/g,' ').trim();
const xOf=s=>(s.match(/https:\/\/x\.com\/[^\s/\]]+/)||[null])[0];
const sections=wiki.split(/^==([^=]+)==$/m);const wikiRows=[];
for(let i=1;i<sections.length;i+=2){const sec=sections[i].trim(),body=sections[i+1];if(!body.includes('{|'))continue;
  for(const blk of body.split(/^\|-\s*$/m).slice(2)){const cells=blk.split(/^\|(?!\})/m).slice(1).map(c=>c.replace(/\|\}[\s\S]*/,'').trim());if(!cells.length||!cells.join(''))continue;
    let g=sec==='NIJISANJI'?'NIJISANJI':sec==='Indies'?'Indie':null;if(sec.startsWith('Agencies')){g=cells.shift()}
    if(g==='Requiem'&&cells.length>4)cells.splice(1,1);// row has extra cell (stray link)
    const [n,ch,role,ref]=cells;if(!strip(n||''))continue;
    const rl=strip(role||'');const cs=(rl.match(/Call sign: (\d+)/)||[])[1]||null;
    wikiRows.push({vtuber:strip(n),x:xOf(n),character:/look at this|^\s*$/.test(ch||'')?null:strip(ch),group:g,role:clean(rl.replace(/Call sign: \d+/,'')),callSign:cs,reference:clean(strip(ref||''))})}}
for(const w of wikiRows){let p=people.find(p=>norm(p.vtuber)===norm(w.vtuber)||norm(p.vtuber).startsWith(norm(w.vtuber))&&norm(w.vtuber).length>4)||people.find(p=>w.character&&p.character&&norm(p.character)===norm(strip(w.character))&&(norm(w.vtuber).startsWith(norm(p.vtuber))||norm(p.vtuber).startsWith(norm(w.vtuber))));
  if(!p){p={vtuber:w.vtuber,character:null,stream:{label:null,url:null,platform:'Unknown',linkSource:'not in sheet'},x:w.x,group:null,role:null,callSign:null,reference:null,sources:[],conflicts:[]};people.push(p)}
  p.sources.push('wiki');p.group=w.group;p.role=w.role;p.callSign=w.callSign;p.reference=w.reference;p.x=p.x||xUrl(w.x);
  if(w.character){if(p.character&&norm(p.character)!==norm(w.character))p.conflicts.push(`character: sheet "${p.character}" vs wiki "${w.character}"`);else p.character=p.character||w.character}}
for(const p of people){if(!p.group){const l=p.stream.label||'';const m=l.match(/【([^】]+)】/);if(m)p.group=m[1].replace(/ EN$/,''),p.groupSource='sheet channel tag';else if(/NIJISANJI/i.test(l))p.group='NIJISANJI';}
  if(p.group&&/first stage/i.test(p.group))p.group='First Stage Production';
  p.avatar=null}  // filled by scripts/fetch-avatars.mjs (npm run avatars)
// ---- Sheet 2: "Basic Informations" (RP names per ID card, affiliation, tags, ID tweets) ----
const SHEET2='https://docs.google.com/spreadsheets/d/10OBxxE7SzhUgbmTB21_lIHTa5a0Fh5RdmA9MteU2cK8/export?format=csv&gid=0';
const s2=parseCSV(await (await fetch(SHEET2)).text());const h2=s2.findIndex(r=>/^twitter$/i.test((r[3]||'').trim()));
const handle=u=>(u||'').replace(/^@/,'').replace(/^https?:\/\/(x|twitter)\.com\//,'').split(/[/?]/)[0].trim().toLowerCase()||null;
const title=s=>s&&s.toLowerCase().replace(/(^|[\s"(\-.])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()).replace(/\bMc(\p{L})/gu,(m,b)=>'Mc'+b.toUpperCase());
const tags=s=>(s||'').split(/\s+/).filter(t=>t.startsWith('#')&&t.length>1);
async function resolve(u){if(!/t\.co\//.test(u))return u;try{const r=await fetch(u,{redirect:'manual',signal:AbortSignal.timeout(8000)});const l=r.headers.get('location');if(l)return l;const b=await r.text();return (b.match(/URL=([^"]+)"/)||[])[1]||u}catch{return u}}
async function link2(raw){let s=(raw||'').replace(/\s+/g,' ').trim();if(!s)return null;let m;
  if(m=s.match(/https?:\/\/\S+/))s=await resolve(m[0]);else if(/^(www\.)?(twitch\.tv|youtube\.com)\//i.test(s))s='https://'+s.replace(/^www\./,'');else return link(s).url?link(s):null;
  s=s.replace(/\/about$/,'');if(/t\.co\//.test(s))return null;
  return{label:s.replace(/^https?:\/\/(www\.)?/,''),url:s,platform:/twitch/i.test(s)?'Twitch':/youtu/i.test(s)?'YouTube':'Other',linkSource:'sheet 2'}}
const log={filled:{},added:[],conflicts:[]};const bump=k=>log.filled[k]=(log.filled[k]||0)+1;
for(const r of s2.slice(h2+1)){const name=clean(r[0]);if(!name)continue;const xh=handle(r[3]);
  let p=people.find(p=>xh&&handle(p.x)===xh)||people.find(p=>norm(p.vtuber)===norm(name)||norm(p.vtuber.split(' ')[0])===norm(name)&&norm(name).length>3);
  if(!p){p={vtuber:name,character:null,stream:{label:null,url:null,platform:'Unknown',linkSource:'not listed'},x:null,group:null,role:null,callSign:null,reference:null,sources:[],conflicts:[]};people.push(p);log.added.push(name)}
  p.sources.push('sheet2');
  if(!p.x&&xh){p.x='https://x.com/'+xh;bump('x')}
  const rp=clean(r[2])?title(clean(r[2]).replace(/\s*\+\s*/g,' / ')):null;
  if(rp){if(!p.character){p.character=rp;bump('character')}else if(norm(p.character)!==norm(rp)){p.conflicts.push(`character: kept "${p.character}", sheet 2 ID card says "${rp}"`);log.conflicts.push(`${p.vtuber}: character "${p.character}" vs "${rp}"`)}}
  const st=await link2(r[5]);
  if(st&&!p.stream.url){if(p.stream.platform==='YouTube'&&st.platform==='Twitch'){log.conflicts.push(`${p.vtuber}: sheet YouTube title "${p.stream.label}", sheet 2 Twitch ${st.url}; Twitch link used, YouTube kept as alt`);p.altStream=p.stream}p.stream=st;bump('streamUrl')}
  const multi=/youtube/i.test(r[5]||'')&&/twitch/i.test(r[5]||'')&&!/https?:|\.tv\//.test(r[5]);if(multi){p.platforms=['YouTube','Twitch'];bump('multiPlatform')}
  const aff=clean(r[4])||'';const staff=(aff.match(/Moderator\/Developer|Moderator/)||[])[0];if(staff){p.staff=staff==='Moderator'?'Moderator':'Moderator / Developer';bump('staff')}
  let g=aff.replace(/\/?(Moderator\/Developer|Moderator)/,'').trim();g=/^indie$/i.test(g)?'Indie':g.replace(/ EN$/,'');if(/^FSP$/.test(g))g='First Stage Production';if(/^PhaseConnect/i.test(g))g='Phase Connect';
  if(g&&!p.group){p.group=g;p.groupSource='sheet 2';bump('group')}else if(g&&g!=='Indie'&&norm(p.group)!==norm(g)&&!norm(p.group).includes(norm(g))&&!norm(g).includes(norm(p.group)))log.conflicts.push(`${p.vtuber}: group "${p.group}" vs "${g}"`);
  const t={art:tags(r[6]),clip:tags(r[7]),live:tags(r[8]),general:tags(r[9])};if(Object.values(t).some(a=>a.length)){p.tags=t;bump('tags')}
  const id=(r[10]||'').match(/https:\/\/(x|twitter)\.com\/[^/\s]+\/status\/\d+/);if(id){p.idTweet=id[0].replace('twitter.com','x.com');bump('idTweet')}}
// ---- Manual additions verified from X announcement posts (scripts/data/manual-additions.json) ----
const mk=u=>u?{label:u.replace(/^https?:\/\/(www\.)?/,''),url:u,platform:/twitch/.test(u)?'Twitch':/youtu/.test(u)?'YouTube':'Other',linkSource:'X bio'}:null;
for(const m of JSON.parse(fs.readFileSync('scripts/data/manual-additions.json','utf8'))){
  const ex=people.find(p=>handle(p.x)===handle(m.x)||norm(p.vtuber)===norm(m.vtuber)||(m.character&&p.character&&norm(p.character)===norm(m.character)));
  if(ex){if(m.x&&!/^https?:\/\//.test(ex.x||""))ex.x=m.x;if(m.idTweetOverride)ex.idTweet=m.idTweetOverride;else if(m.idTweet)ex.idTweet??=m.idTweet;if(m.role&&!ex.role){ex.role=m.role;ex.roleSource='X'}if(m.characterOverride&&ex.character!==m.characterOverride){if(ex.character)ex.conflicts.push(`character: sheet "${ex.character}" replaced by X post "${m.characterOverride}"`);ex.character=m.characterOverride;ex.characterSource='X'}ex.character??=m.character;if(!ex.group||ex.group==='Indie'&&m.group!=='Indie')ex.group=m.group;if(m.alt&&ex.stream.url!==m.alt){const alt=mk(m.alt);if(!ex.altStream)ex.altStream=alt;else if(!ex.altStream.url&&ex.altStream.platform===alt.platform)Object.assign(ex.altStream,{url:alt.url,label:alt.label,linkSource:alt.linkSource})};if(!ex.stream.url&&m.stream)ex.stream=mk(m.stream);ex.sources.push('X');continue} // already listed: fill gaps only
  people.push({vtuber:m.vtuber,character:m.character,stream:mk(m.stream)||{label:null,url:null,platform:'Unknown',linkSource:'not listed'},x:m.x,group:m.group,groupSource:'X',role:m.role??null,callSign:null,reference:null,sources:['X'],conflicts:[],idTweet:m.idTweet,...(m.alt?{altStream:mk(m.alt)}:{}),...(m.platforms?{platforms:m.platforms}:{})})}
{const O=JSON.parse(fs.readFileSync('scripts/data/x-overrides.json','utf8'));for(const p of people){const o=p.x&&O[p.x.split('/').pop().toLowerCase()];if(o){p.x='https://x.com/'+o.x;if(p.idTweet)p.idTweet=p.idTweet.replace(/x\.com\/[^/]+\//,`x.com/${o.x}/`)}if(p.x&&!/^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}$/.test(p.x))p.x=null}}
for(const p of people)p.avatar=null;
// unify group spelling (e.g. HOLOSTARS vs Holostars): keep the most common variant per key
{const key=g=>g.toLowerCase().replace(/[^a-z0-9]/g,'');const c={};for(const p of people)if(p.group)(c[key(p.group)]??={})[p.group]=(c[key(p.group)][p.group]||0)+1;
 for(const p of people)if(p.group){const v=c[key(p.group)];p.group=Object.keys(v).sort((x,y)=>v[y]-v[x]||(/[a-z]/.test(y)?1:-1))[0]}}
fs.mkdirSync('scripts/data',{recursive:true});fs.writeFileSync('scripts/data/sheet2-merge-log.json',JSON.stringify(log,null,1));
console.log('sheet2:',JSON.stringify(log.filled),'added',log.added.length,log.added.join(', '),'conflicts',log.conflicts.length);
const meta={event:'District V — Season 2 (DistrictV2)',format:'GTA V roleplay server event (per wiki categories: Series, Roleplay)',hashtag:'#DistrictV2 (unverified)',dates:null,officialAccount:null,notes:['Dates, server name and official account not stated in either source','Avatars self-hosted under /avatars (see scripts/fetch-avatars.mjs)'],sources:{wiki:WIKI,sheet:SHEET,sheet2:SHEET2},scrapedAt:new Date().toISOString()};
fs.writeFileSync('src/data/districtv.json',JSON.stringify({meta,participants:people.sort((a,b)=>a.vtuber.localeCompare(b.vtuber))},null,1));
console.log(people.length,'participants;',wikiRows.length,'wiki rows; wiki-only:',people.filter(p=>!p.sources.includes('sheet')).map(p=>p.vtuber).join(', '));
console.log('conflicts:',people.flatMap(p=>p.conflicts.map(c=>p.vtuber+': '+c)));
