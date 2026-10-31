// Fails if any emoji or icon-like unicode glyph appears in src/ (use Phosphor icons instead).
import fs from 'node:fs'; import path from 'node:path'
const RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2460}-\u{24FF}\u{FE0F}\u{200D}\u{20E3}\u{3030}\u{303D}\u{3297}\u{3299}]/u
const hits = []
const walk = d => fs.readdirSync(d).forEach(f => { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) return walk(p)
  fs.readFileSync(p, 'utf8').split('\n').forEach((l, i) => { const m = l.match(RE); if (m) hits.push(`${p}:${i + 1}  U+${m[0].codePointAt(0).toString(16).toUpperCase()}  ${l.trim().slice(0, 80)}`) }) })
walk('src'); if (fs.existsSync('index.html')) { const l = fs.readFileSync('index.html', 'utf8'); if (RE.test(l)) hits.push('index.html') }
if (hits.length) { console.error('Emoji/symbol glyphs found (use @phosphor-icons/react):\n' + hits.join('\n')); process.exit(1) } else console.log('no emoji in src')
