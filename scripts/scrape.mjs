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
const people=rows.slice(hi+1).filter(r=>clean(r[0])).map(r=>({vtuber:clean(r[0]),character:clean(r[1]),stream:link(r[2]),x:clean(r[3]),group:null,role:null,callSign:null,reference:null,sources:['sheet'],conflicts:[]}));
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
for(const w of wikiRows){let p=people.find(p=>norm(p.vtuber)===norm(w.vtuber)||norm(p.vtuber).startsWith(norm(w.vtuber))&&norm(w.vtuber).length>4);
  if(!p){p={vtuber:w.vtuber,character:null,stream:{label:null,url:null,platform:'Unknown',linkSource:'not in sheet'},x:w.x,group:null,role:null,callSign:null,reference:null,sources:[],conflicts:[]};people.push(p)}
  p.sources.push('wiki');p.group=w.group;p.role=w.role;p.callSign=w.callSign;p.reference=w.reference;p.x=p.x||w.x;
  if(w.character){if(p.character&&norm(p.character)!==norm(w.character))p.conflicts.push(`character: sheet "${p.character}" vs wiki "${w.character}"`);else p.character=p.character||w.character}}
for(const p of people){if(!p.group){const l=p.stream.label||'';const m=l.match(/【([^】]+)】/);if(m)p.group=m[1].replace(/ EN$/,''),p.groupSource='sheet channel tag';else if(/NIJISANJI/i.test(l))p.group='NIJISANJI';}
  if(p.group&&/first stage/i.test(p.group))p.group='First Stage Production';
  p.avatar=null}  // filled by scripts/fetch-avatars.mjs (npm run avatars)
const meta={event:'District V — Season 2 (DistrictV2)',format:'GTA V roleplay server event (per wiki categories: Series, Roleplay)',hashtag:'#DistrictV2 (unverified)',dates:null,officialAccount:null,notes:['Dates, server name and official account not stated in either source','Avatars self-hosted under /avatars (see scripts/fetch-avatars.mjs)'],sources:{wiki:WIKI,sheet:SHEET},scrapedAt:new Date().toISOString()};
fs.writeFileSync('src/data/districtv.json',JSON.stringify({meta,participants:people.sort((a,b)=>a.vtuber.localeCompare(b.vtuber))},null,1));
console.log(people.length,'participants;',wikiRows.length,'wiki rows; wiki-only:',people.filter(p=>!p.sources.includes('sheet')).map(p=>p.vtuber).join(', '));
console.log('conflicts:',people.flatMap(p=>p.conflicts.map(c=>p.vtuber+': '+c)));
