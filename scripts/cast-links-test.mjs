// Cast link and static count checks. node scripts/cast-links-test.mjs
import fs from 'node:fs'
const d = JSON.parse(fs.readFileSync('src/data/districtv.json', 'utf8'))
const yt = JSON.parse(fs.readFileSync('scripts/data/youtube-channels.json', 'utf8')).channels
const tw = JSON.parse(fs.readFileSync('scripts/data/twitch-channels.json', 'utf8')).channels
const html = fs.readFileSync('index.html', 'utf8')
const og = fs.readFileSync('scripts/og/og.html', 'utf8')
let fail = 0
const ok = (l, c, x = '') => { if (!c) fail++; console.log(`${c ? 'PASS' : 'FAIL'}  ${l}${x ? '  ' + JSON.stringify(x) : ''}`) }
const xiulan = d.participants.find(p => p.vtuber === 'Xiulan Long')
const hirano = d.participants.find(p => p.vtuber === 'Hirano Kokoro')
ok('cast is 267', d.participants.length === 267, d.participants.length)
ok('xiulan youtube is a real href', xiulan?.altStream?.platform === 'YouTube' && xiulan.altStream.url === 'https://www.youtube.com/@XiulanLong', xiulan?.altStream)
ok('hirano youtube href stays', hirano?.altStream?.url === 'https://www.youtube.com/@HiranoKokoro' && hirano.character === 'Ro Signal', hirano?.altStream)
ok('youtube ids for the Holodex fallback', yt['xiulan-long']?.channelId === 'UCa2e3c0SDA5aeFTROIPz9eA' && yt['xiulan-long']?.url === 'https://www.youtube.com/@XiulanLong' && yt['hirano-kokoro']?.channelId === 'UC_lUyHT9gyGffD15oNaFRgw' && yt['hirano-kokoro']?.url === 'https://www.youtube.com/@HiranoKokoro')
ok('twitch ids', tw['xiulan-long']?.login === 'xiulanlong' && tw['xiulan-long']?.userId === '675644104' && tw['hirano-kokoro']?.login === 'hiranokokoro' && tw['hirano-kokoro']?.userId === '746850395')
ok('static meta says 267', html.includes('267 VTubers') && !html.includes('266 VTubers'))
ok('og template says 267', og.includes('267 VTubers') && !og.includes('266 VTubers'))
console.log(fail ? `\n${fail} failed` : '\nall passed')
process.exit(fail ? 1 : 0)
