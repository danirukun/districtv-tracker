// Event log markers on the timeline: which VTuber row, and where along the time axis.
// node --experimental-strip-types scripts/timeline-events-test.mjs
import { placeTimelineEvents, eventKindLabel, eventMarkIcon, eventMarkLabel, CLUSTER_PX } from '../src/timeline-events.ts'

let fail = 0
const ok = (label, cond, extra = '') => {
  if (!cond) fail++
  const tail = extra === '' ? '' : '  ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${label}${tail}`)
}

const H = 36e5
const t0 = Date.parse('2026-11-03T23:00:00Z')
const t1 = t0 + 24 * H
const xOf = t => (t - t0) / 1000
const people = [
  { id: 'finana-ryugu', vtuber: 'Finana Ryugu', character: 'Clover Field', x: 'https://x.com/FinanaRyugu', avatar: '/avatars/finana-ryugu.webp' },
  { vtuber: 'Lan Philia', character: 'Juniper Su', x: 'https://x.com/LanPhilia', avatar: '/avatars/lan-philia.webp' },
  { id: 'ghost', vtuber: 'Ghost Person', character: 'Nobody Here', x: 'https://x.com/ghostperson', avatar: '/avatars/ghost.webp' },
]
const lanes = ['finana-ryugu', 'lan-philia']
const at = ms => new Date(t0 + ms).toISOString().replace('.000Z', 'Z')
const entry = (over = {}) => ({
  id: 'x:1',
  kind: 'role_change',
  summary: 'Finana Ryugu promoted to Officer',
  postedAt: at(5 * H),
  sources: [{ url: 'https://x.com/FinanaRyugu/status/1', author: 'FinanaRyugu' }],
  model: 'Grok',
  ...over,
})
const place = (entries, over = {}) => placeTimelineEvents({ entries, people, laneIds: lanes, t0, t1, xOf, ...over })
const byPid = marks => Object.fromEntries(marks.map(m => [m.pid + ':' + m.entries.map(e => e.id).join('+'), m]))

ok('kind labels are the event log text', eventKindLabel('promotion') === 'Promotion' && eventKindLabel('role_change') === 'Role change' && eventKindLabel('event') === 'Event' && eventKindLabel('rp') === 'RP development' && eventKindLabel('other') === 'Event')
ok('one event keeps its type icon', eventMarkIcon([{ kind: 'promotion' }]) === 'promotion' && eventMarkIcon([{ kind: 'role_change' }]) === 'role_change' && eventMarkIcon([{ kind: 'event' }]) === 'event' && eventMarkIcon([{ kind: 'rp' }]) === 'rp')
ok('a repeated type keeps that icon and a mix uses the stack icon', eventMarkIcon([{ kind: 'rp' }, { kind: 'rp' }]) === 'rp' && eventMarkIcon([{ kind: 'role_change' }, { kind: 'event' }]) === 'mixed' && eventMarkIcon([{ kind: 'nope' }]) === 'event')
ok('mark label names the VTuber, the type, and the summary', eventMarkLabel('Finana Ryugu', [{ kind: 'role_change', summary: 'Finana Ryugu promoted to Officer' }]) === 'Finana Ryugu, Role change, Finana Ryugu promoted to Officer')
ok('cluster label counts events', eventMarkLabel('CROC', [{ kind: 'rp', summary: 'One' }, { kind: 'event', summary: 'Two' }]) === 'CROC, 2 events. RP development, One. Event, Two')
ok('labels do not say streamer or name the model', !/streamer|grok|\u2014/i.test(eventMarkLabel('Finana Ryugu', [{ kind: 'event', summary: 'A post' }])))

const explicit = place([entry({ summary: 'Lan Philia is also in this sentence', participants: ['finana-ryugu'] })])
ok('explicit participant id wins over a name in the summary', explicit.length === 1 && explicit[0].pid === 'finana-ryugu' && explicit[0].x === xOf(Date.parse(explicit[0].entries[0].postedAt)))

const handle = place([entry({ id: 'x:h', summary: 'A short post', participants: undefined, sources: [{ url: 'https://x.com/FinanaRyugu/status/2', author: 'FinanaRyugu' }] })])
ok('source handle matches the VTuber row', handle.length === 1 && handle[0].pid === 'finana-ryugu')

const name = place([entry({ id: 'x:n', summary: 'Lan Philia opens the cafe', sources: [{ url: 'https://x.com/news/status/3', author: 'news' }] })])
ok('VTuber name in the summary matches that row', name.length === 1 && name[0].pid === 'lan-philia' && name[0].x === 5 * H / 1000)

const character = place([entry({ id: 'x:c', summary: 'Juniper Su clocks in', sources: [{ url: 'https://x.com/news/status/4', author: 'news' }] })])
ok('character name in the summary matches that row', character.length === 1 && character[0].pid === 'lan-philia')

const avatarId = place([entry({ id: 'x:a', summary: 'Unrelated', participants: ['lan-philia'], sources: [{ url: 'https://x.com/news/status/5', author: 'news' }] })])
ok('avatar slug is the row id when the cast record has no id', avatarId.length === 1 && avatarId[0].pid === 'lan-philia')

const both = place([entry({ id: 'x:b', summary: 'Finana Ryugu meets Lan Philia', sources: [{ url: 'https://x.com/news/status/6', author: 'news' }] })])
ok('one event can sit on every matching row', both.length === 2 && both.map(m => m.pid).sort().join() === 'finana-ryugu,lan-philia')

const missing = place([entry({ id: 'x:g', summary: 'Ghost Person arrives', participants: ['ghost'] })])
ok('an event with no visible row adds nothing', missing.length === 0)

const emptyList = place([entry({ id: 'x:e', summary: 'Finana Ryugu promoted to Officer', participants: [] })])
ok('an empty participant list matches no row', emptyList.length === 0)

const edges = place([
  entry({ id: 'x:start', postedAt: at(0) }),
  entry({ id: 'x:end', postedAt: at(24 * H) }),
  entry({ id: 'x:before', postedAt: at(-1) }),
  entry({ id: 'x:bad', postedAt: 'not-a-time' }),
])
ok('the window is half-open at the row start', edges.length === 1 && edges[0].entries[0].id === 'x:start' && edges[0].x === 0 && edges[0].t === t0)

const near = place([
  entry({ id: 'x:p', postedAt: at(0), summary: 'First' }),
  entry({ id: 'x:q', postedAt: at(10_000), summary: 'Second' }),
  entry({ id: 'x:r', postedAt: at(28_000), summary: 'Third' }),
], { clusterPx: 18 })
const nearMap = byPid(near)
ok('markers within the cluster gap share one stamp on the earliest time', near.length === 2 && nearMap['finana-ryugu:x:p+x:q'].x === 0 && nearMap['finana-ryugu:x:p+x:q'].entries.map(e => e.summary).join() === 'First,Second' && nearMap['finana-ryugu:x:r'].x === 28)

const apart = place([
  entry({ id: 'x:p', postedAt: at(0) }),
  entry({ id: 'x:q', postedAt: at((CLUSTER_PX + 1) * 1000) }),
])
ok('default cluster gap keeps a farther pair apart', CLUSTER_PX === 18 && apart.length === 2 && apart[0].x === 0 && apart[1].x === 19)

const touch = place([
  entry({ id: 'x:p', postedAt: at(0) }),
  entry({ id: 'x:q', postedAt: at(CLUSTER_PX * 1000) }),
])
ok('default cluster gap joins a pair on the boundary', touch.length === 1 && touch[0].entries.length === 2 && touch[0].x === 0)

const lanesApart = place([
  entry({ id: 'x:f', postedAt: at(0), summary: 'Finana Ryugu promoted to Officer', participants: ['finana-ryugu'] }),
  entry({ id: 'x:l', postedAt: at(1000), summary: 'Lan Philia opens the cafe', participants: ['lan-philia'] }),
])
ok('close times on different rows stay on their own rows', lanesApart.length === 2 && lanesApart.every(m => m.entries.length === 1))

const dup = place([entry({ id: 'x:d' }), entry({ id: 'x:d', summary: 'Finana Ryugu promoted again' })])
ok('a repeated entry id is placed once', dup.length === 1 && dup[0].entries.length === 1 && dup[0].entries[0].summary === 'Finana Ryugu promoted to Officer')

const stripped = place([entry()])
ok('placed entries keep the summary and sources and drop the model name', stripped[0].entries[0].sources[0].author === 'FinanaRyugu' && stripped[0].entries[0].summary.startsWith('Finana') && !JSON.stringify(stripped).includes('Grok'))

ok('no rows and no events is empty', placeTimelineEvents({ entries: [], people, laneIds: [], t0, t1, xOf }).length === 0)
ok('a bad cast does not throw', placeTimelineEvents({ entries: [entry(), null], people: null, laneIds: lanes, t0, t1, xOf }).length === 0)

console.log(fail ? `\n${fail} failed` : '\nall passed')
process.exit(fail ? 1 : 0)
