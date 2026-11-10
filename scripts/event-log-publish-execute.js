async () => {
  const command = null
  const nowIso = new Date().toISOString()
  if (!command || typeof command !== 'object') return { ok: false, error: 'missing_command' }
  const structuredClone = globalThis.structuredClone ? globalThis.structuredClone : (v => v == null ? v : JSON.parse(JSON.stringify(v)))
// Event log document rules. The Worker reads. The Grok Bot routine writes through the
// Cloudflare MCP script, which calls applyPublish. This file does not call X.
const FINANA_URL = 'https://x.com/FinanaRyugu/status/2118666175559106714'
const FINANA_AT = '2026-11-06T11:25:53Z'
const EVENT_LOG_KEY = 'event-log:v1'
const EVENT_STATUS_KEY = 'event-log:status'
const KV_NAMESPACE_ID = '2a0ed014a88f4d3098b5c1755a0c4b72'
const KV_NAMESPACE_NAME = 'districtv-avatars'
const KV_BINDING = 'AV'
const DISCLAIMER = 'These cards are AI summaries of public posts about a roleplay event. Promotions, crimes, arrests and other plot points are story. They are not real-world reports or allegations.'
const ATTRIBUTION = 'Each summary names the model that wrote it and links to the public post or posts it summarizes.'
const MIN_T = Date.parse('2026-11-01T00:00:00Z')
const MAX_ENTRIES = 2000
const MAX_BYTES = 900_000
const KINDS = new Set(['promotion', 'role_change', 'event', 'rp'])
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2460}-\u{24FF}\u{FE0F}\u{200D}\u{20E3}\u{3030}\u{303D}\u{3297}\u{3299}]/u
const EM_DASH = /\u2014/

const SEED_ENTRY = {
  id: 'x:2118666175559106714',
  kind: 'promotion',
  framing: 'roleplay',
  summary: 'Finana Ryugu promoted to Officer',
  subjects: [{ vtuber: 'Finana Ryugu', character: 'Clover Field', participantId: 'finana-ryugu' }],
  sources: [{ url: FINANA_URL, postedAt: FINANA_AT, author: 'FinanaRyugu' }],
  postedAt: FINANA_AT,
  eventAtPrecision: 'post',
  model: 'Grok',
  note: 'Post time only. The post says Finana Ryugu is promoted to Officer. It does not give a separate time for the promotion.',
  createdAt: FINANA_AT,
  updatedAt: FINANA_AT,
}
const SEED_RANK = {
  vtuber: 'Finana Ryugu',
  participantId: 'finana-ryugu',
  character: 'Clover Field',
  occupation: 'Police',
  rank: 'Officer',
  callSign: null,
  sourceUrl: FINANA_URL,
  postedAt: FINANA_AT,
  note: 'Rank from the public post. Occupation stays Police. Call sign is not set by this override.',
}
const SEED = { version: 1, revision: 0, lastSuccessAt: null, entries: [SEED_ENTRY], rankOverrides: [SEED_RANK] }

const clone = v => structuredClone(v)
function canonTime(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(s)) return null
  const d = new Date(s)
  if (Number.isNaN(d.getTime())) return null
  const withMs = s.includes('.') ? s : s.replace('Z', '.000Z')
  if (d.toISOString() !== withMs) return null
  return d.toISOString().replace(/\.000Z$/, 'Z')
}
function cleanText(s, max) {
  if (typeof s !== 'string') return null
  const t = s.trim()
  if (!t || t.length > max || EMOJI.test(t) || EM_DASH.test(t) || /https?:\/\//i.test(t)) return null
  return t
}
function parseStatusUrl(url) {
  if (typeof url !== 'string' || url.length > 120) return null
  const m = /^https:\/\/(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})\/?$/.exec(url)
  if (!m) return null
  return { author: m[1], statusId: m[2], canonical: `https://x.com/${m[1]}/status/${m[2]}` }
}
function asDoc(v) {
  if (v == null) return null
  if (typeof v === 'string') { try { return JSON.parse(v) } catch { return { version: 0 } } }
  return v
}
function reject(error, state, status) {
  return { ok: false, error, writeState: false, writeStatus: false, state, status }
}
function parseParticipants(raw) {
  if (raw?.participants == null) return { ok: true, participants: undefined }
  if (!Array.isArray(raw.participants) || raw.participants.length > 6) return { ok: false, error: 'invalid_participants' }
  const ids = []
  const seen = new Set()
  for (const id of raw.participants) {
    if (typeof id !== 'string' || !/^[a-z0-9-]{1,80}$/.test(id) || seen.has(id)) return { ok: false, error: 'invalid_participants' }
    seen.add(id)
    ids.push(id)
  }
  return { ok: true, participants: ids }
}
function validateEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'invalid_entry' }
  if (raw.framing !== 'roleplay') return { ok: false, error: 'invalid_framing' }
  if (!KINDS.has(raw.kind)) return { ok: false, error: 'invalid_kind' }
  if (raw.eventAtPrecision !== 'post') return { ok: false, error: 'invalid_precision' }
  const summary = cleanText(raw.summary, 200)
  if (!summary) return { ok: false, error: 'invalid_summary' }
  const model = cleanText(raw.model, 40)
  if (!model) return { ok: false, error: 'invalid_model' }
  const note = raw.note == null || raw.note === '' ? '' : cleanText(raw.note, 240)
  if (note == null) return { ok: false, error: 'invalid_note' }
  if (!Array.isArray(raw.sources) || raw.sources.length < 1 || raw.sources.length > 8) return { ok: false, error: 'invalid_sources' }
  const sources = []
  const seen = new Set()
  for (const s of raw.sources) {
    const u = parseStatusUrl(s?.url)
    const postedAt = canonTime(s?.postedAt)
    if (!u || !postedAt) return { ok: false, error: 'invalid_source' }
    if (seen.has(u.canonical)) return { ok: false, error: 'duplicate_source' }
    seen.add(u.canonical)
    if (s?.author != null && s.author !== '' && s.author !== u.author) return { ok: false, error: 'invalid_author' }
    sources.push({ url: u.canonical, postedAt, author: u.author })
  }
  const postedAt = canonTime(raw.postedAt)
  if (!postedAt || postedAt !== sources[0].postedAt) return { ok: false, error: 'posted_at_mismatch' }
  const id = `x:${parseStatusUrl(sources[0].url).statusId}`
  if (raw.id != null && raw.id !== id) return { ok: false, error: 'invalid_id' }
  if (!Array.isArray(raw.subjects) || raw.subjects.length < 1 || raw.subjects.length > 6) return { ok: false, error: 'invalid_subjects' }
  const subjects = []
  for (const s of raw.subjects) {
    const vtuber = cleanText(s?.vtuber, 80)
    if (!vtuber) return { ok: false, error: 'invalid_subject' }
    const character = s?.character == null || s.character === '' ? null : cleanText(s.character, 80)
    if (s?.character && character == null) return { ok: false, error: 'invalid_subject' }
    const participantId = s?.participantId == null || s.participantId === '' ? null : s.participantId
    if (participantId != null && !/^[a-z0-9-]{1,80}$/.test(participantId)) return { ok: false, error: 'invalid_subject' }
    subjects.push({ vtuber, character, participantId })
  }
  const peopleIds = parseParticipants(raw)
  if (!peopleIds.ok) return peopleIds
  const entry = { id, kind: raw.kind, framing: 'roleplay', summary, subjects, sources, postedAt, eventAtPrecision: 'post', model, note }
  if (peopleIds.participants) entry.participants = peopleIds.participants
  return { ok: true, entry }
}
function isValidStoredEntry(raw) {
  return validateEntry(raw).ok && !!canonTime(raw?.createdAt) && !!canonTime(raw?.updatedAt)
}
function validateRank(raw, entries) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'invalid_rank' }
  if (raw.callSign != null) return { ok: false, error: 'call_sign' }
  const vtuber = cleanText(raw.vtuber, 80)
  const rank = cleanText(raw.rank, 40)
  if (!vtuber || !rank || /^\d+$/.test(rank)) return { ok: false, error: 'invalid_rank' }
  const occupation = raw.occupation == null || raw.occupation === '' ? null : cleanText(raw.occupation, 40)
  if (raw.occupation && !occupation) return { ok: false, error: 'invalid_rank' }
  const character = raw.character == null || raw.character === '' ? null : cleanText(raw.character, 80)
  if (raw.character && !character) return { ok: false, error: 'invalid_rank' }
  const participantId = raw.participantId == null || raw.participantId === '' ? null : raw.participantId
  if (participantId != null && !/^[a-z0-9-]{1,80}$/.test(participantId)) return { ok: false, error: 'invalid_rank' }
  const u = parseStatusUrl(raw.sourceUrl)
  const postedAt = canonTime(raw.postedAt)
  if (!u || !postedAt) return { ok: false, error: 'invalid_rank_source' }
  const entry = (entries ?? []).find(e => e.sources?.some(s => s.url === u.canonical))
  const src = entry?.sources?.find(s => s.url === u.canonical)
  if (!src || postedAt !== src.postedAt) return { ok: false, error: 'rank_source_missing' }
  const note = raw.note == null || raw.note === '' ? '' : cleanText(raw.note, 240)
  if (note == null) return { ok: false, error: 'invalid_rank' }
  return { ok: true, rank: { vtuber, participantId, character, occupation, rank, callSign: null, sourceUrl: u.canonical, postedAt, note } }
}
function isDoc(s) {
  return !!s && s.version === 1 && Array.isArray(s.entries) && Array.isArray(s.rankOverrides) && (s.lastSuccessAt == null || !!canonTime(s.lastSuccessAt)) && Number.isInteger(s.revision) && s.revision >= 0
}
function indexUrls(entries) {
  const map = new Map()
  for (const e of entries) for (const s of e.sources ?? []) {
    if (map.has(s.url)) return null
    map.set(s.url, e.id)
  }
  return map
}
function withSeed(doc) {
  const next = clone(doc)
  const ids = new Set(next.entries.map(e => e.id))
  for (const s of SEED.entries) if (!ids.has(s.id)) next.entries.push(clone(s))
  const have = new Set(next.rankOverrides.map(r => r.participantId || r.vtuber))
  for (const s of SEED.rankOverrides) if (!have.has(s.participantId || s.vtuber)) next.rankOverrides.push(clone(s))
  return next
}
function sameEntry(a, b) {
  return a.kind === b.kind && a.summary === b.summary && a.note === b.note && a.model === b.model && a.postedAt === b.postedAt && a.framing === b.framing && a.eventAtPrecision === b.eventAtPrecision && JSON.stringify(a.subjects) === JSON.stringify(b.subjects) && JSON.stringify(a.sources) === JSON.stringify(b.sources) && JSON.stringify(a.participants ?? null) === JSON.stringify(b.participants ?? null)
}
function statusSame(a, b) {
  return !!a && a.lastAttemptAt === b.lastAttemptAt && a.lastStatus === b.lastStatus && a.lastError === b.lastError && a.lastSuccessAt === b.lastSuccessAt
}
function applyPublish(state, status, command, nowIso) {
  const now = canonTime(nowIso)
  if (!now) return reject('invalid_now', state, status)
  if (!command || typeof command !== 'object' || Array.isArray(command)) return reject('invalid_command', state, status)
  const checkedAt = canonTime(command.checkedAt)
  if (!checkedAt) return reject('invalid_checked_at', state, status)
  const checkedMs = Date.parse(checkedAt)
  if (checkedMs < MIN_T || checkedMs > Date.parse(now) + 5 * 60 * 1000) return reject('invalid_checked_at', state, status)
  if (command.op === 'fail') {
    if ('entries' in command || 'rankUpdates' in command) return reject('invalid_command', state, status)
    const error = cleanText(command.error, 200)
    if (!error) return reject('invalid_error', state, status)
    if (status?.lastAttemptAt && Date.parse(checkedAt) < Date.parse(status.lastAttemptAt)) return { ok: true, error: null, writeState: false, writeStatus: false, state, status }
    const nextStatus = { lastAttemptAt: checkedAt, lastStatus: 'failed', lastError: error, lastSuccessAt: isDoc(state) ? state.lastSuccessAt ?? null : null }
    return { ok: true, error: null, writeState: false, writeStatus: !statusSame(status, nextStatus), state, status: nextStatus }
  }
  if (command.op !== 'check' || !Array.isArray(command.entries) || !Array.isArray(command.rankUpdates)) return reject('invalid_command', state, status)
  if (state != null && !isDoc(state)) return reject('stored_invalid', state, status)
  if (state != null) {
    for (const e of state.entries) if (!isValidStoredEntry(e)) return reject('stored_invalid', state, status)
    if (!indexUrls(state.entries)) return reject('stored_invalid', state, status)
  }
  const built = []
  for (const raw of command.entries) {
    const v = validateEntry(raw)
    if (!v.ok) return reject(v.error, state, status)
    const postedMs = Date.parse(v.entry.postedAt)
    if (postedMs < MIN_T || postedMs > checkedMs + 5 * 60 * 1000) return reject('invalid_date', state, status)
    built.push(v.entry)
  }
  const batchIds = new Set()
  const batchUrls = new Set()
  for (const e of built) {
    if (batchIds.has(e.id)) return reject('duplicate', state, status)
    batchIds.add(e.id)
    for (const s of e.sources) {
      if (batchUrls.has(s.url)) return reject('duplicate', state, status)
      batchUrls.add(s.url)
    }
  }
  let next = withSeed(state ?? { version: 1, revision: 0, lastSuccessAt: null, entries: [], rankOverrides: [] })
  const owned = indexUrls(next.entries)
  if (!owned) return reject('stored_invalid', state, status)
  for (const e of built) for (const s of e.sources) {
    const owner = owned.get(s.url)
    if (owner && owner !== e.id) return reject('duplicate', state, status)
  }
  let changed = state == null
  for (const e of built) {
    const i = next.entries.findIndex(x => x.id === e.id)
    const keptPeople = e.participants !== undefined ? e.participants : next.entries[i]?.participants
    const row = { ...e, createdAt: i < 0 ? checkedAt : next.entries[i].createdAt, updatedAt: checkedAt }
    if (keptPeople !== undefined) row.participants = keptPeople
    else delete row.participants
    if (i < 0) {
      next.entries.push(row)
      changed = true
    } else if (!sameEntry(next.entries[i], row)) {
      next.entries[i] = row
      changed = true
    }
  }
  const kept = []
  for (const r of next.rankOverrides) {
    const v = validateRank(r, next.entries)
    if (v.ok) kept.push(v.rank)
  }
  if (kept.length !== next.rankOverrides.length) { next.rankOverrides = kept; changed = true } else next.rankOverrides = kept
  const ranks = []
  for (const raw of command.rankUpdates) {
    const v = validateRank(raw, next.entries)
    if (!v.ok) return reject(v.error, state, status)
    ranks.push(v.rank)
  }
  const seenV = new Set(), seenI = new Set()
  for (const r of ranks) {
    if (seenV.has(r.vtuber) || (r.participantId && seenI.has(r.participantId))) return reject('duplicate', state, status)
    seenV.add(r.vtuber)
    if (r.participantId) seenI.add(r.participantId)
  }
  for (const r of ranks) {
    const i = next.rankOverrides.findIndex(x => (r.participantId && x.participantId === r.participantId) || x.vtuber === r.vtuber)
    if (i < 0) { next.rankOverrides.push(r); changed = true }
    else if (JSON.stringify(next.rankOverrides[i]) !== JSON.stringify(r)) { next.rankOverrides[i] = r; changed = true }
  }
  if (next.entries.length > MAX_ENTRIES) return reject('too_large', state, status)
  const prevSuccess = next.lastSuccessAt
  if (!prevSuccess || Date.parse(checkedAt) > Date.parse(prevSuccess)) { next.lastSuccessAt = checkedAt; changed = true }
  if (changed) next.revision = (state?.revision ?? 0) + 1
  if (JSON.stringify(next).length > MAX_BYTES) return reject('too_large', state, status)
  const attemptIsNewer = !status?.lastAttemptAt || Date.parse(checkedAt) >= Date.parse(status.lastAttemptAt)
  const nextStatus = attemptIsNewer
    ? { lastAttemptAt: checkedAt, lastStatus: 'ok', lastError: null, lastSuccessAt: next.lastSuccessAt }
    : status
  const writeState = changed
  const writeStatus = attemptIsNewer && !statusSame(status, nextStatus)
  return { ok: true, error: null, writeState, writeStatus, state: writeState ? next : state, status: nextStatus }
}
async function runPublish(io, command, nowIso) {
  const before = structuredClone(await io.getState())
  const status = structuredClone(await io.getStatus())
  const result = applyPublish(before, status, command, nowIso)
  if (!result.ok) return result
  if (result.writeState) {
    const again = await io.getState()
    const beforeRev = before == null ? null : before.revision
    const againRev = again == null ? null : again.revision
    if (beforeRev !== againRev) return { ok: false, error: 'conflict', writeState: false, writeStatus: false, state: before, status }
    await io.putState(result.state)
  }
  if (result.writeStatus) await io.putStatus(result.status)
  return result
}
function sortEntries(entries) {
  return [...entries].sort((a, b) => Date.parse(b.postedAt) - Date.parse(a.postedAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
}
function parseLimit(limitRaw) {
  if (limitRaw == null || limitRaw === '') return 20
  if (!/^\d+$/.test(String(limitRaw))) return null
  const n = Number(limitRaw)
  return n >= 1 && n <= 50 ? n : null
}
function paginateEntries(entries, limitRaw, cursor) {
  const limit = parseLimit(limitRaw)
  if (limit == null) return { error: 'invalid_limit' }
  const sorted = sortEntries(entries)
  let start = 0
  if (cursor) {
    const i = sorted.findIndex(e => e.id === cursor)
    if (i < 0) return { error: 'invalid_cursor' }
    start = i + 1
  }
  const slice = sorted.slice(start, start + limit)
  return { limit, total: sorted.length, nextCursor: start + limit < sorted.length ? slice.at(-1).id : null, entries: slice }
}
function normalizeStatus(status, lastSuccessAt) {
  const time = v => v == null || v === '' ? null : canonTime(v)
  const attempt = time(status?.lastAttemptAt)
  const success = time(status?.lastSuccessAt)
  const known = status && (status.lastStatus === 'none' || status.lastStatus === 'ok' || status.lastStatus === 'failed') && (status.lastAttemptAt == null || attempt) && (status.lastSuccessAt == null || success) && (status.lastError == null || typeof status.lastError === 'string') && (status.lastStatus !== 'failed' || (typeof status.lastError === 'string' && status.lastError.length > 0))
  if (!known) return lastSuccessAt ? { lastAttemptAt: lastSuccessAt, lastStatus: 'ok', lastError: null, lastSuccessAt } : { lastAttemptAt: null, lastStatus: 'none', lastError: null, lastSuccessAt: null }
  return { lastAttemptAt: attempt, lastStatus: status.lastStatus, lastError: status.lastStatus === 'failed' ? status.lastError : null, lastSuccessAt: success ?? (status.lastStatus === 'failed' ? null : lastSuccessAt) }
}
function unionLog(state) {
  const degraded = state != null && !isDoc(state)
  const source = !degraded && state ? state : { entries: [], rankOverrides: [] }
  const entries = []
  for (const e of source.entries ?? []) if (isValidStoredEntry(e)) entries.push(e)
  const ids = new Set(entries.map(e => e.id))
  for (const s of SEED.entries) if (!ids.has(s.id)) entries.push(clone(s))
  const ranks = []
  for (const r of source.rankOverrides ?? []) if (validateRank(r, entries).ok && r.callSign == null) ranks.push(r)
  const have = new Set(ranks.map(r => r.participantId || r.vtuber))
  for (const s of SEED.rankOverrides) if (!have.has(s.participantId || s.vtuber)) ranks.push(clone(s))
  const lastSuccessAt = !degraded && state?.lastSuccessAt ? canonTime(state.lastSuccessAt) : null
  return { degraded, lastSuccessAt, entries: sortEntries(entries), ranks }
}
function publicRead(state, status) {
  const view = unionLog(state)
  return { ...view, status: normalizeStatus(status, view.degraded ? null : view.lastSuccessAt) }
}
function rankOverridesOf(doc) {
  return unionLog(asDoc(doc)).ranks
}
const foldName = s => String(s ?? '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').trim()
const personId = p => (typeof p?.id === 'string' && p.id) || (String(p?.avatar || '').match(/\/avatars\/([^/]+)\.webp$/) || [])[1] || null
function peopleForEntry(entry, people) {
  const list = Array.isArray(people) ? people : []
  if (Array.isArray(entry?.participants)) {
    const byId = new Map(list.map(p => [personId(p), p]))
    return entry.participants.map(id => byId.get(id)).filter(Boolean)
  }
  const handles = new Set((entry?.sources || []).map(s => String(s.author || '').toLowerCase()))
  const summary = foldName(entry?.summary)
  const out = [], seen = new Set()
  for (const p of list) {
    const id = personId(p)
    if (!id || seen.has(id)) continue
    const handle = String(p.x || '').split('/').pop().toLowerCase()
    const name = foldName(p.vtuber), character = foldName(p.character)
    if ((handle && handles.has(handle)) || (name.length >= 4 && summary.includes(name)) || (character.length >= 4 && summary.includes(character))) {
      seen.add(id)
      out.push(p)
    }
  }
  return out
}
function applyRankOverrides(people, overrides) {
  const list = Array.isArray(overrides) ? overrides : []
  return people.map(p => {
    const o = list.find(x => x && x.callSign == null && ((p.id && x.participantId === p.id) || x.vtuber === p.vtuber))
    if (!o?.rank) return p
    let role = p.role ?? null
    if (o.occupation && role === o.rank) role = o.occupation
    if (!role && o.occupation) role = o.occupation
    return { ...p, role, rank: o.rank, rankSource: { url: o.sourceUrl, postedAt: o.postedAt, note: o.note || '' } }
  })
}

  const NS = "2a0ed014a88f4d3098b5c1755a0c4b72"
  const kvGet = async (key) => {
    try {
      const v = await cloudflare.request({ method: 'GET', path: `/accounts/${accountId}/storage/kv/namespaces/${NS}/values/${encodeURIComponent(key)}` })
      return asDoc(v)
    } catch (e) {
      if (String(e && e.message || e).includes('404')) return null
      throw e
    }
  }
  const kvPut = async (key, value) => {
    await cloudflare.request({ method: 'PUT', path: `/accounts/${accountId}/storage/kv/namespaces/${NS}/values/${encodeURIComponent(key)}`, body: JSON.stringify(value), contentType: 'text/plain; charset=utf-8' })
  }
  const result = await runPublish({
    getState: () => kvGet("event-log:v1"),
    getStatus: () => kvGet("event-log:status"),
    putState: (v) => kvPut("event-log:v1", v),
    putStatus: (v) => kvPut("event-log:status", v),
  }, command, nowIso)
  return { ok: result.ok, error: result.error ?? null, writeState: !!result.writeState, writeStatus: !!result.writeStatus, revision: result.state && result.state.revision != null ? result.state.revision : null, entries: result.state && result.state.entries ? result.state.entries.length : null, lastSuccessAt: result.status && result.status.lastSuccessAt || null, lastStatus: result.status && result.status.lastStatus || null }
}
