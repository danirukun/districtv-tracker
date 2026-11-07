// Writes scripts/event-log-publish-execute.js for the Cloudflare MCP execute tool.
// The routine replaces `const command = null` for each check. It does not deploy a Worker.
import fs from 'node:fs'
import { EVENT_LOG_KEY, EVENT_STATUS_KEY, KV_NAMESPACE_ID } from '../worker/event-log-core.js'

export function buildExecuteSource(coreSrc) {
  const body = coreSrc
    .replace(/^export function /gm, 'function ')
    .replace(/^export const /gm, 'const ')
    .replace(/^export \{[\s\S]*?\}\n?/gm, '')
  return `async () => {
  const command = null
  const nowIso = new Date().toISOString()
  if (!command || typeof command !== 'object') return { ok: false, error: 'missing_command' }
  const structuredClone = globalThis.structuredClone ? globalThis.structuredClone : (v => v == null ? v : JSON.parse(JSON.stringify(v)))
${body}
  const NS = ${JSON.stringify(KV_NAMESPACE_ID)}
  const kvGet = async (key) => {
    try {
      const v = await cloudflare.request({ method: 'GET', path: \`/accounts/\${accountId}/storage/kv/namespaces/\${NS}/values/\${encodeURIComponent(key)}\` })
      return asDoc(v)
    } catch (e) {
      if (String(e && e.message || e).includes('404')) return null
      throw e
    }
  }
  const kvPut = async (key, value) => {
    await cloudflare.request({ method: 'PUT', path: \`/accounts/\${accountId}/storage/kv/namespaces/\${NS}/values/\${encodeURIComponent(key)}\`, body: JSON.stringify(value), contentType: 'text/plain; charset=utf-8' })
  }
  const result = await runPublish({
    getState: () => kvGet(${JSON.stringify(EVENT_LOG_KEY)}),
    getStatus: () => kvGet(${JSON.stringify(EVENT_STATUS_KEY)}),
    putState: (v) => kvPut(${JSON.stringify(EVENT_LOG_KEY)}, v),
    putStatus: (v) => kvPut(${JSON.stringify(EVENT_STATUS_KEY)}, v),
  }, command, nowIso)
  return { ok: result.ok, error: result.error ?? null, writeState: !!result.writeState, writeStatus: !!result.writeStatus, revision: result.state && result.state.revision != null ? result.state.revision : null, entries: result.state && result.state.entries ? result.state.entries.length : null, lastSuccessAt: result.status && result.status.lastSuccessAt || null, lastStatus: result.status && result.status.lastStatus || null }
}
`
}

if (process.argv[1]?.endsWith('event-log-connector.mjs')) {
  const src = buildExecuteSource(fs.readFileSync(new URL('../worker/event-log-core.js', import.meta.url), 'utf8'))
  fs.writeFileSync(new URL('./event-log-publish-execute.js', import.meta.url), src)
  console.log('wrote scripts/event-log-publish-execute.js')
}
