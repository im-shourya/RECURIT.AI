'use client'

import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'

import { Reveal } from './motion'

export function CTASection() {
  // Deliberately not pinned. This is the last beat before the footer, so
  // holding it for extra viewport-heights only delays the footer, and tying
  // its opacity to scroll progress left the primary CTA invisible at the ends
  // of the pin. A plain section with a single on-view reveal is calmer and
  // reliable.
  return (
    <section className="relative bg-background px-4 py-24 sm:px-6 sm:py-32 lg:px-8">
      <Reveal className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl border border-border bg-card px-6 py-20 text-center shadow-[var(--highlight)] sm:py-28">
        {/* Cobalt and violet light falling from the top edge */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_80%_at_30%_0%,color-mix(in_srgb,var(--primary)_28%,transparent),transparent_70%),radial-gradient(55%_75%_at_75%_0%,color-mix(in_srgb,var(--ai)_24%,transparent),transparent_70%)]"
        />
        <div aria-hidden className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-link/60 to-transparent" />

        <div className="relative flex flex-col items-center">
          <h2 className="section-title text-fade text-balance mb-5">
            Run your next drive <br className="hidden sm:block" />
            in one place.
          </h2>
          <p className="mb-10 max-w-md text-base text-muted-foreground">
            One apply link, task submissions, AI voice interviews and your decision.
          </p>
          <div className="flex flex-col items-center gap-3 sm:flex-row">
            <Link
              href="/auth/register"
              className="press group inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.22),var(--glow-primary)] transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              Get started
              <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:-translate-y-px group-hover:translate-x-px" aria-hidden />
            </Link>
            <Link
              href="/#how-it-works"
              className="press inline-flex h-12 items-center rounded-xl border border-border bg-background/40 px-6 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-background/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              See how it works
            </Link>
          </div>
        </div>
      </Reveal>
    </section>
  )
}
