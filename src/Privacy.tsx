import { ChartLine, Cookie, Database, XLogo, ArrowSquareOut } from '@phosphor-icons/react'
import { SiteNav } from './App'
import type { ReactNode } from 'react'
const Row = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) =>
  <section className="flex items-start gap-3 py-4 border-b-2 border-tower/10">
    <span className="mt-0.5 shrink-0 text-tower">{icon}</span>
    <div className="min-w-0"><h2 className="font-display font-bold text-ink text-base">{title}</h2><div className="mt-1 text-sm text-ink/75 leading-relaxed">{children}</div></div>
  </section>
const a = 'underline hover:text-ink'
export default function Privacy() {
  return <div className="min-h-screen">
    <header className="paper text-ink"><SiteNav sub="Privacy" /></header>
    <main className="max-w-2xl mx-auto px-4 pt-5 pb-10">
      <h1 className="font-display italic font-bold text-tower text-2xl md:text-3xl uppercase">Privacy</h1>
      <Row icon={<ChartLine size={20} weight="bold" />} title="Analytics">
        This site uses <a className={a} href="https://plausible.io" target="_blank" rel="noopener noreferrer">Plausible Analytics</a> to count visits. It records aggregate numbers only, such as page views, referrers and country. No IP addresses or personal data are stored. The stream clock for OBS also sends anonymous events when it is set up and used. <a className={`${a} inline-flex items-center gap-1`} href="https://plausible.io/data-policy" target="_blank" rel="noopener noreferrer">Plausible data policy<ArrowSquareOut size={12} weight="bold" /></a>
      </Row>
      <Row icon={<Cookie size={20} weight="bold" />} title="No cookies, no accounts">
        There are no cookies, sign-ins or ad trackers, and nothing follows you across other sites.
      </Row>
      <Row icon={<Database size={20} weight="bold" />} title="Participant data">
        Everything listed about participants is public information from their own profiles, the community wiki and sheets, and Holodex.
      </Row>
      <Row icon={<XLogo size={20} weight="bold" />} title="Contact">
        Questions or a correction: message <a className={a} href="https://x.com/danirukun" target="_blank" rel="noopener noreferrer">@danirukun</a> on X.
      </Row>
    </main>
  </div>
}
