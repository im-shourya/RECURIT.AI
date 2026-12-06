'use client'

import { motion, useReducedMotion } from 'framer-motion'

import { Reveal, appleOut } from './motion'

const SIDES = [
  {
    id: 'for-organizations',
    eyebrow: 'For hiring teams',
    title: 'From sign-up to decision.',
    tone: { chip: 'bg-link/12 text-link' },
    steps: [
      'Create a drive with the role, task and deadline.',
      'Share one link or QR code.',
      'Review the work and invite the strongest to interview.',
      'Watch recordings, read transcripts and make the call.',
    ],
  },
  {
    id: 'for-candidates',
    eyebrow: 'For candidates',
    title: 'Simple to apply.',
    tone: { chip: 'bg-success/15 text-success' },
    steps: [
      'Open the link. No account needed.',
      'Upload the task or share a repository before the deadline.',
      'If invited, answer a recorded interview in the browser.',
      'Hear back by email and follow progress on a private status page.',
    ],
  },
] as const

export function AudienceSection() {
  const reduce = useReducedMotion()
  return (
    <section id="how-it-works" className="scroll-mt-16 border-y border-border bg-surface-elevated/50 py-28 sm:py-36">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-14 text-center">
          <h2 className="section-title text-foreground">Built for both sides.</h2>
        </Reveal>

        <div className="grid gap-6 md:grid-cols-2">
          {SIDES.map((side, i) => (
            <Reveal key={side.id} delay={i * 0.08}>
              <div id={side.id} className="panel h-full scroll-mt-24 p-8 shadow-elevation-3 sm:p-10">
                <span className="eyebrow mb-3 block text-base!">{side.eyebrow}</span>
                <h3 className="mb-8 text-2xl font-semibold sm:text-3xl tracking-tight text-foreground">{side.title}</h3>
                <motion.ol
                  className="space-y-4"
                  initial={reduce ? false : 'hidden'}
                  whileInView="shown"
                  viewport={{ once: true, margin: '-15% 0px' }}
                  transition={{ staggerChildren: 0.07, delayChildren: 0.25 + i * 0.08 }}
                >
                  {side.steps.map((step, n) => (
                    <motion.li
                      key={step}
                      variants={{ hidden: { opacity: 0, y: 8 }, shown: { opacity: 1, y: 0 } }}
                      transition={{ duration: 0.4, ease: appleOut }}
                      className="flex gap-4 text-base leading-relaxed text-muted-foreground"
                    >
                      <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md font-mono text-xs ${side.tone.chip}`}>{n + 1}</span>
                      {step}
                    </motion.li>
                  ))}
                </motion.ol>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
