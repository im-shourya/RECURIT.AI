import Link from 'next/link'
import { ArrowUpRight } from '@/components/icons'

import { Navbar } from '@/components/navbar'
import { Footer } from '@/components/footer'

export const PRODUCT_PAGES = [
  { href: '/how-it-works', label: 'How it works' },
  { href: '/hiring-drives', label: 'Hiring drives' },
  { href: '/task-submissions', label: 'Task submissions' },
  { href: '/ai-interviews', label: 'AI interviews' },
  { href: '/ai', label: 'How AI is used' },
] as const

type Section = { heading: string; paragraphs: string[] }

export function ProductPage({
  path,
  title,
  lead,
  sections,
}: {
  path: string
  title: string
  lead: string
  sections: Section[]
}) {
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main id="main-content" className="mx-auto max-w-3xl px-4 py-20 sm:px-6 sm:py-28">
        <h1 className="hero-title text-foreground text-balance mb-6">{title}</h1>
        <p className="body-large mb-14 text-muted-foreground">{lead}</p>

        {sections.map((s) => (
          <section key={s.heading} className="mb-12">
            <h2 className="mb-4 text-2xl font-semibold tracking-tight text-foreground">{s.heading}</h2>
            {s.paragraphs.map((p) => (
              <p key={p} className="mb-4 text-base leading-relaxed text-muted-foreground">
                {p}
              </p>
            ))}
          </section>
        ))}

        <Link
          href="/auth/register"
          className="press group inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground"
        >
          Get started
          <ArrowUpRight className="h-4 w-4" aria-hidden />
        </Link>

        <nav aria-label="More about RECRUIT.AI" className="mt-16 border-t border-border pt-8">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {PRODUCT_PAGES.filter((p) => p.href !== path).map((p) => (
              <li key={p.href}>
                <Link href={p.href} className="text-muted-foreground transition-colors hover:text-foreground">
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </main>
      <Footer />
    </div>
  )
}
