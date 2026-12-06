'use client'

import { motion, useReducedMotion } from 'framer-motion'
import { Building2, User } from 'lucide-react'

import { Reveal, appleOut } from './motion'

const SIDES = [
  {
    id: 'for-organizations',
    eyebrow: 'For hiring teams',
    title: 'From sign-up to decision.',
    icon: Building2,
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
    icon: User,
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
    <section id="how-it-works" className="scroll-mt-16 bg-background py-28 sm:py-36">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <Reveal className="mb-14 text-center">
          <h2 className="section-title text-foreground">Built for both sides.</h2>
        </Reveal>

        <div className="grid gap-6 md:grid-cols-2">
          {SIDES.map((side, i) => (
            <Reveal key={side.id} delay={i * 0.08}>
              <div id={side.id} className="panel h-full scroll-mt-24 p-8 sm:p-10">
                <side.icon className="mb-6 size-6 text-link" aria-hidden="true" />
                <span className="eyebrow mb-2 block">{side.eyebrow}</span>
                <h3 className="mb-8 text-2xl font-semibold tracking-tight text-foreground">{side.title}</h3>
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
                      className="flex gap-4 text-sm leading-relaxed text-muted-foreground"
                    >
                      <span className="font-mono text-xs leading-6 text-link">0{n + 1}</span>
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
