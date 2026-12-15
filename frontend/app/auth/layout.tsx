'use client'

import Link from 'next/link'
import { motion, useReducedMotion } from 'framer-motion'
import { ChevronLeft } from '@/components/icons'

// Split layout adapted from Hirael's Login 03 (MIT, Mohammad Shehadeh).
const ENTER =
  'animate-in fade-in slide-in-from-bottom-4 duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] fill-mode-both motion-reduce:animate-none'

// True of the product as it ships; this panel once carried an invented testimonial.
const FACTS = ['One link per drive', 'Recruiters decide', 'Every decision on record'] as const

// Deterministic per-path offset, so server and client render the same durations.
const jitter = (i: number) => {
  const value = Math.sin(i + 1) * 10_000
  return value - Math.floor(value)
}

function FloatingPaths({ position }: { position: number }) {
  const reduceMotion = useReducedMotion()
  const paths = Array.from({ length: 36 }, (_, i) => ({
    id: i,
    d: `M-${380 - i * 5 * position} -${189 + i * 6}C-${380 - i * 5 * position} -${189 + i * 6} -${
      312 - i * 5 * position
    } ${216 - i * 6} ${152 - i * 5 * position} ${343 - i * 6}C${616 - i * 5 * position} ${470 - i * 6} ${
      684 - i * 5 * position
    } ${875 - i * 6} ${684 - i * 5 * position} ${875 - i * 6}`,
    width: 0.5 + i * 0.03,
  }))

  return (
    <svg className="absolute inset-0 h-full w-full text-link" fill="none" viewBox="0 0 696 316" aria-hidden>
      {paths.map((path) => (
        <motion.path
          key={path.id}
          d={path.d}
          initial={{ pathLength: 0.3 }}
          animate={reduceMotion ? undefined : { pathLength: 1, pathOffset: [0, 1, 0] }}
          stroke="currentColor"
          className="opacity-60"
          strokeOpacity={0.1 + path.id * 0.03}
          strokeWidth={path.width}
          transition={{ duration: 20 + jitter(path.id) * 10, repeat: Infinity, ease: 'linear' }}
        />
      ))}
    </svg>
  )
}

function Brand({ className }: { className?: string }) {
  return (
    <Link href="/" className={className}>
      <span className="text-xl font-extrabold tracking-tight">
        RECRUIT<span className="text-link">.</span>AI
      </span>
    </Link>
  )
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-svh overflow-hidden bg-background lg:grid lg:grid-cols-2">
      <aside className="relative hidden h-full flex-col overflow-hidden border-e border-border bg-card p-10 lg:flex">
        <div className="pointer-events-none absolute inset-0">
          <FloatingPaths position={1} />
          <FloatingPaths position={-1} />
        </div>
        {/* Fades the paths out so the text at the bottom stays readable */}
        <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-card" />

        <Brand className={`${ENTER} relative z-10 self-start`} />

        <figure style={{ animationDelay: '240ms' }} className={`${ENTER} relative z-10 mt-auto flex flex-col gap-4`}>
          <p className="text-3xl font-semibold leading-tight tracking-tight text-balance">
            Run your next recruitment drive in one place.{' '}
            <span className="text-muted-foreground">People decide, not the software.</span>
          </p>
          <figcaption className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
            {FACTS.map((fact, i) => (
              <span key={fact} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden className="text-border">|</span>}
                {fact}
              </span>
            ))}
          </figcaption>
        </figure>
      </aside>

      <main id="main-content" className="relative flex min-h-svh flex-col justify-center px-8 py-20">
        <Link
          href="/"
          className={`${ENTER} absolute start-5 top-7 inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground`}
        >
          <ChevronLeft className="size-4" aria-hidden />
          Home
        </Link>

        <div className="mx-auto w-full sm:max-w-sm">
          <Brand className={`${ENTER} mb-8 inline-block lg:hidden`} />
          {children}
        </div>
      </main>
    </div>
  )
}
