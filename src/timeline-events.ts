// Place event-log entries on timeline rows. Matching is peopleForEntry: an optional
// participants id list, otherwise the source handle, VTuber name, or character name.
import { peopleForEntry } from '../worker/event-log-core.js'

export const CLUSTER_PX = 18

const KIND: Record<string, string> = { promotion: 'Promotion', role_change: 'Role change', event: 'Event', rp: 'RP development' }

export type CastPerson = { id?: string; vtuber: string; character?: string | null; avatar?: string | null; x?: string | null }
export type LogSource = { url?: string; author?: string }
export type LogEntry = {
  id?: string
  kind?: string
  summary?: string
  postedAt?: string
  participants?: string[]
  sources?: LogSource[]
  model?: string
} | null
export type TimelineEventHit = {
  id: string
  kind: string
  summary: string
  postedAt: string
  t: number
  sources: { url: string; author: string }[]
}
export type TimelineEventMark = { key: string; pid: string; x: number; t: number; entries: TimelineEventHit[] }

export const eventKindLabel = (kind: string) => KIND[kind] ?? 'Event'

export const eventMarkIcon = (entries: { kind: string }[]) => {
  const kinds = [...new Set(entries.map(e => e.kind))]
  if (kinds.length !== 1) return 'mixed'
  return kinds[0] in KIND ? kinds[0] : 'event'
}

export const eventMarkLabel = (vtuber: string, entries: { kind: string; summary: string }[]) => {
  const body = entries.map(e => `${eventKindLabel(e.kind)}, ${e.summary}`).join('. ')
  return entries.length === 1 ? `${vtuber}, ${body}` : `${vtuber}, ${entries.length} events. ${body}`
}

const personKey = (p: CastPerson) =>
  (typeof p.id === 'string' && p.id) || (String(p.avatar || '').match(/\/avatars\/([^/]+)\.webp$/) || [])[1] || ''

const sourcesOf = (entry: NonNullable<LogEntry>) =>
  (entry.sources ?? []).flatMap(s => (s?.url && s.author ? [{ url: s.url, author: s.author }] : []))

type Hit = TimelineEventHit & { x: number }

const clusterLane = (pid: string, hits: Hit[], clusterPx: number): TimelineEventMark[] => {
  const sorted = [...hits].sort((a, b) => a.t - b.t || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const marks: TimelineEventMark[] = []
  let group: Hit[] = []
  const flush = () => {
    if (!group.length) return
    const anchor = group[0]
    marks.push({
      key: `${pid}:${group.map(g => g.id).join('+')}`,
      pid,
      x: anchor.x,
      t: anchor.t,
      entries: group.map(({ x: _x, ...e }) => e),
    })
    group = []
  }
  for (const hit of sorted) {
    if (group.length && Math.abs(hit.x - group[0].x) > clusterPx) flush()
    group.push(hit)
  }
  flush()
  return marks
}

export const placeTimelineEvents = ({
  entries,
  people,
  laneIds,
  t0,
  t1,
  xOf,
  clusterPx = CLUSTER_PX,
}: {
  entries: LogEntry[] | null | undefined
  people: CastPerson[] | null | undefined
  laneIds: Iterable<string>
  t0: number
  t1: number
  xOf: (t: number) => number
  clusterPx?: number
}): TimelineEventMark[] => {
  const lanes = new Set(laneIds)
  const cast = Array.isArray(people) ? people : []
  const byLane = new Map<string, Hit[]>()
  const seen = new Set<string>()
  for (const entry of entries ?? []) {
    if (!entry || typeof entry.id !== 'string' || seen.has(entry.id)) continue
    const t = Date.parse(entry.postedAt ?? '')
    if (!Number.isFinite(t) || t < t0 || t >= t1) continue
    seen.add(entry.id)
    const ids = [...new Set(peopleForEntry(entry, cast).map(personKey).filter(id => id && lanes.has(id)))]
    if (!ids.length) continue
    const hit: Omit<Hit, 'x'> = {
      id: entry.id,
      kind: entry.kind ?? 'event',
      summary: entry.summary ?? '',
      postedAt: entry.postedAt ?? '',
      t,
      sources: sourcesOf(entry),
    }
    for (const pid of ids) {
      const list = byLane.get(pid) ?? []
      list.push({ ...hit, x: xOf(t) })
      byLane.set(pid, list)
    }
  }
  return [...byLane.entries()].flatMap(([pid, hits]) => clusterLane(pid, hits, clusterPx))
    .sort((a, b) => a.pid.localeCompare(b.pid) || a.t - b.t || (a.key < b.key ? -1 : 1))
}
