'use client'

import type { PointerEvent } from 'react'
import { CheckSquare, FileUp, Link as LinkIcon, Mail, QrCode, UserCheck, Video } from 'lucide-react'

import { cn } from '@/lib/utils'
import { Reveal } from './motion'

const capabilities = [
  {
    id: '01',
    title: 'Recorded Interviews',
    description: 'Candidates answer a structured interview in the browser while their camera records. You watch the recording and read the transcript.',
    icon: Video,
    ai: true,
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
  if (kind === 'interview') {
    return (
      <div aria-hidden className="flex h-16 items-center gap-1">
        {WAVE.map((h, i) => (
          <span
            key={i}
            className="w-1.5 rounded-full bg-ai/70 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-y-110"
            style={{ height: `${h}%`, transitionDelay: `${i * 12}ms` }}
          />
        ))}
      </div>
    )
  }
  if (kind === 'decisions') {
    return (
      <ul aria-hidden className="space-y-2 text-xs">
        {[
          ['Candidate A', 'Selected', 'bg-success text-success-foreground'],
          ['Candidate B', 'Interviewed', 'bg-ai-subtle'],
          ['Candidate C', 'Submitted', 'bg-primary-subtle'],
        ].map(([name, status, cls]) => (
          <li key={name} className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3 py-2">
            <span className="text-muted-foreground">{name}</span>
            <span className={cn('rounded-md px-2 py-0.5 font-medium', cls)}>{status}</span>
          </li>
        ))}
      </ul>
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
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-12 max-w-2xl">
          <h2 className="section-title text-foreground">Everything a drive needs.</h2>
          <p className="mt-4 text-lg text-muted-foreground">
            From the first application to the final decision, without a spreadsheet in sight.
          </p>
        </Reveal>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" onPointerMove={trackSpotlight}>
          {capabilities.map((cap, i) => {
            const Icon = cap.icon
            const ai = 'ai' in cap && cap.ai
            return (
              <Reveal key={cap.id} delay={(i % 3) * 0.06} className={cn('flex', 'span' in cap && cap.span)}>
                <article
                  className={cn(
                    'panel spotlight group flex w-full flex-col justify-between gap-8 overflow-hidden p-7 transition-colors duration-150 hover:border-foreground/15',
                    ai && '[--spot:var(--ai)] bg-[radial-gradient(120%_90%_at_100%_0%,var(--ai-subtle),transparent_60%)]',
                  )}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div
                      className={cn(
                        'flex size-10 shrink-0 items-center justify-center rounded-xl border border-border',
                        ai ? 'bg-ai-subtle' : 'bg-primary-subtle',
                      )}
                    >
                      <Icon className="size-5" aria-hidden />
                    </div>
                    <span className="font-mono text-2xs text-muted-foreground">{cap.id}</span>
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
