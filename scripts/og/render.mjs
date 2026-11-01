// Renders public/og.png (1200x630) from scripts/og/og.html
import { chromium } from 'playwright'; const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1200, height: 630 } })
await p.goto(new URL('./og.html', import.meta.url).href, { waitUntil: 'networkidle' }); await p.screenshot({ path: 'public/og.png' }); await b.close()
