'use client'

import type { PointerEvent } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { CheckSquare, FileUp, Link as LinkIcon, Mail, QrCode, UserCheck, Video } from '@/components/icons'

import { cn } from '@/lib/utils'
import { Reveal, appleOut } from './motion'

const capabilities = [
  {
    id: '01',
    title: 'AI Interviews',
    description: 'Candidates answer a structured interview in the browser with their camera on. You read the transcript, the scores and the reasons behind them.',
    icon: Video,
    span: 'lg:col-span-2',
    visual: 'interview',
  },
  {
    id: '02',
    title: 'Task Submissions',
    description: 'Candidates upload their work or share a repository from a private link, before the deadline you set.',
    icon: FileUp,
  },
  {
    id: '03',
    title: 'You Choose Who Interviews',
    description: 'Nobody is selected or rejected automatically. Interview invites are automatic only when you turn them on; otherwise a recruiter reviews the work and invites the candidates worth talking to.',
    icon: UserCheck,
  },
  {
    id: '04',
    title: 'Decisions in Bulk',
    description: 'Select or reject one candidate or a hundred at once. Each one is emailed the outcome, and the decision is kept in the audit trail.',
    icon: CheckSquare,
    span: 'lg:col-span-2',
    visual: 'decisions',
  },
  {
    id: '05',
    title: 'Instant Drive Links',
    description: 'Generate shareable links and QR codes for your recruitment drives. Candidates apply without making an account.',
    icon: LinkIcon,
    span: 'lg:col-span-2',
    visual: 'link',
  },
  {
    id: '06',
    title: 'Email That Arrives',
    description: 'Confirmations, tasks, interview invitations and results go through an outbox that retries until each one is delivered.',
    icon: Mail,
  },
] as const

// Fixed bar heights for the interview waveform; illustrative, not data.
const WAVE = [30, 55, 80, 45, 95, 60, 35, 70, 100, 50, 75, 40, 85, 55, 30, 65, 90, 45, 25, 60]

function Visual({ kind }: { kind?: string }) {
  const reduce = useReducedMotion()
  if (kind === 'interview') {
    return (
      <div aria-hidden className="flex h-16 items-center gap-1">
        {WAVE.map((h, i) => (
          <span
            key={i}
            className="animate-wave w-1.5 rounded-full bg-link/70"
            style={{ height: `${h}%`, animationDelay: `${-(i % 7) * 0.2}s` }}
          />
        ))}
      </div>
    )
  }
  if (kind === 'decisions') {
    return (
      <motion.ul
        aria-hidden
        className="space-y-2 text-xs"
        initial={reduce ? false : 'hidden'}
        whileInView="shown"
        viewport={{ once: true, margin: '-15% 0px' }}
        transition={{ staggerChildren: 0.12, delayChildren: 0.2 }}
      >
        {[
          ['Candidate A', 'Selected', 'bg-success text-success-foreground'],
          ['Candidate B', 'Interviewed', 'bg-info/12 text-info'],
          ['Candidate C', 'Submitted', 'bg-primary-subtle'],
        ].map(([name, status, cls]) => (
          <motion.li
            key={name}
            variants={{ hidden: { opacity: 0, x: -12 }, shown: { opacity: 1, x: 0 } }}
            transition={{ duration: 0.45, ease: appleOut }}
            className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3 py-2"
          >
            <span className="text-muted-foreground">{name}</span>
            <motion.span
              // The verdict lands after its row, with a small settle.
              variants={{ hidden: { opacity: 0, scale: 0.9 }, shown: { opacity: 1, scale: 1 } }}
              transition={{ type: 'spring', duration: 0.5, bounce: 0.2, delay: 0.15 }}
              className={cn('rounded-md px-2 py-0.5 font-medium', cls)}
            >
              {status}
            </motion.span>
          </motion.li>
        ))}
      </motion.ul>
    )
  }
  if (kind === 'link') {
    return (
      <div aria-hidden className="flex items-center gap-3">
        <span className="flex-1 truncate rounded-lg border border-border bg-background/60 px-3 py-2 font-mono text-xs text-muted-foreground">
          recruit.ai/apply/<span className="text-link">8f3k2q</span>
        </span>
        <span className="flex size-10 items-center justify-center rounded-lg border border-border bg-background/60">
          <QrCode className="size-5 text-foreground" />
        </span>
      </div>
    )
  }
  return null
}

// Brand accents only (cobalt, lime), alternated so neighbouring tiles differ.
const TINTS = [
  { card: 'bg-link/[0.05]', icon: 'border-link/25 bg-link/12 text-link' },
  { card: 'bg-success/[0.05]', icon: 'border-success/25 bg-success/12 text-success' },
] as const

/** Feeds the cursor position to the hovered tile's .spotlight highlight. */
function trackSpotlight(e: PointerEvent<HTMLElement>) {
  if (e.pointerType !== 'mouse') return
  const tile = (e.target as HTMLElement).closest('article')
  if (!tile) return
  const r = tile.getBoundingClientRect()
  tile.style.setProperty('--mx', `${e.clientX - r.left}px`)
  tile.style.setProperty('--my', `${e.clientY - r.top}px`)
}

export function CapabilitiesSection() {
  return (
    <section id="features" className="relative border-t border-border/40 bg-background py-24 sm:py-32">
      <div aria-hidden className="dot-grid pointer-events-none absolute inset-0" />
      <div className="relative mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-12 max-w-2xl">
          <h2 className="section-title text-foreground">Everything a drive needs.</h2>
          <p className="mt-4 text-lg text-muted-foreground">
            From the first application to the final decision, without a spreadsheet in sight.
          </p>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onPointerMove={trackSpotlight}>
          {capabilities.map((cap, i) => {
            const Icon = cap.icon
            return (
              <Reveal key={cap.id} delay={(i % 3) * 0.06} className={cn('flex', 'span' in cap && cap.span)}>
                <article className={cn('panel spotlight group flex w-full flex-col justify-between gap-8 overflow-hidden p-7 transition-[transform,box-shadow,border-color] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-foreground/15 hover:shadow-elevation-3', TINTS[i % 2].card)}>
                  <div className={cn('flex size-10 shrink-0 items-center justify-center rounded-xl border', TINTS[i % 2].icon)}>
                    <Icon className="size-5" aria-hidden />
                  </div>

                  {'visual' in cap && <Visual kind={cap.visual} />}

                  <div>
                    <h3 className="mb-2 text-lg font-semibold tracking-tight text-foreground">{cap.title}</h3>
                    <p className="text-sm leading-relaxed text-muted-foreground">{cap.description}</p>
                  </div>
                </article>
              </Reveal>
            )
          })}
        </div>
      </div>
    </section>
  )
}
