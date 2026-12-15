import Link from 'next/link'
import { ArrowLeft, Info } from '@/components/icons'

import { LEGAL } from '@/components/footer'
import { cn } from '@/lib/utils'

// Fixed, not generated: the date tells readers when the text last changed.
export const LEGAL_UPDATED = '8 December 2026'

export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <Link href="/" className="text-base font-semibold tracking-tight text-foreground">
            RECRUIT<span className="text-link">.AI</span>
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden />
            Home
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-5xl px-4 py-12 sm:py-16 lg:grid lg:grid-cols-[11rem_1fr] lg:gap-14">
        {/* Every policy one click from every other: a row on phones, a sticky list on desktop */}
        <nav aria-label="Policies" className="-mx-4 mb-10 overflow-x-auto px-4 lg:mx-0 lg:mb-0 lg:px-0">
          <ul className="flex gap-1 lg:sticky lg:top-8 lg:flex-col">
            {LEGAL.map((link) => {
              const current = link.label === title
              return (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={current ? 'page' : undefined}
                    className={cn(
                      'block whitespace-nowrap rounded-lg px-3 py-1.5 text-sm transition-colors duration-150',
                      current ? 'bg-secondary font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {link.label}
                  </Link>
                </li>
              )
            })}
          </ul>
        </nav>

        <main id="main-content" className="min-w-0 max-w-3xl">
          <p className="text-sm font-medium text-link">Legal</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight text-balance">{title}</h1>
          <p className="mt-3 text-sm text-muted-foreground">Last updated {LEGAL_UPDATED}</p>

          <p role="note" className="mt-8 flex gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
            <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
            Draft under legal review. RECRUIT.AI is offered in India only, to people aged 18 or older.
          </p>

          {/* No typography plugin: style the plain elements the pages write, tables included, so every policy matches. */}
          <div
            className={cn(
              'mt-12 space-y-12 leading-relaxed text-muted-foreground',
              '[&_a]:text-link [&_a]:underline [&_a]:underline-offset-2 [&_li]:mt-1.5 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:pl-5',
              '[&_thead]:bg-muted/50 [&_th]:px-4 [&_th]:py-3 [&_th]:text-left [&_th]:text-xs [&_th]:font-medium [&_th]:uppercase [&_th]:tracking-wide [&_th]:text-muted-foreground',
              '[&_td]:px-4 [&_td]:py-3 [&_td]:align-top [&_tbody_tr]:border-t [&_tbody_tr]:border-border',
            )}
          >
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-8 space-y-3">
      <h2 id={`${id}-title`} className="group text-xl font-semibold tracking-tight text-foreground">
        <a href={`#${id}`} className="!text-foreground !no-underline">
          {title}
          <span className="ml-2 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" aria-hidden>#</span>
        </a>
      </h2>
      {children}
    </section>
  )
}
