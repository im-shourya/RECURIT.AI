'use client'

import { useRef } from 'react'
import { motion, useScroll, useTransform, useReducedMotion } from 'framer-motion'
import Link from 'next/link'
import { ArrowUpRight } from '@/components/icons'

import { appleOut } from './motion'
import { DotField } from './dot-field'

const HEADLINE: { word: string; accent?: boolean }[] = [{ word: 'Hiring,' }, { word: 'rethought.', accent: true }]

export function HeroSection() {
  const prefersReducedMotion = useReducedMotion()
  const sectionRef = useRef<HTMLElement>(null)

  // The hero recedes as you scroll past it — fades and settles back slightly,
  // so the next section feels like it rises over the top of it.
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start start', 'end start'],
  })
  const opacity = useTransform(scrollYProgress, [0, 0.6], [1, 0])
  const scale = useTransform(scrollYProgress, [0, 1], [1, 0.94])
  const y = useTransform(scrollYProgress, [0, 1], [0, 60])

  const stage = prefersReducedMotion ? {} : { opacity, scale, y }

  return (
    <section
      ref={sectionRef}
      className="relative h-screen flex flex-col justify-center items-center overflow-hidden bg-background"
    >
      {/* Glyph terrain along the lower edges, fading out towards the copy */}
      <DotField terrain={0.9} className="pointer-events-none absolute inset-0 size-full" />

      <motion.div
        style={stage}
        className="relative w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center"
      >
        {/* Each word rises out of a soft blur, one after the other */}
        <h1 className="hero-title text-foreground mb-6">
          {HEADLINE.map(({ word, accent }, i) => (
            <motion.span
              key={word}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.6, delay: 0.1 + i * 0.06, ease: appleOut }}
              className={accent ? 'inline-block text-muted-foreground' : 'inline-block'}
            >
              {word}
              {i < HEADLINE.length - 1 && '\u00a0'}
            </motion.span>
          ))}
        </h1>

        {/* Subtitle */}
        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.12, ease: appleOut }}
          className="body-large text-muted-foreground text-balance mx-auto max-w-xl mb-10"
        >
          Create drives. Interview candidates. Evaluate with evidence.
        </motion.p>

        {/* Actions */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, delay: 0.22, ease: appleOut }}
          className="flex flex-col sm:flex-row items-center justify-center gap-3"
        >
          <Link
            href="/auth/register"
            className="press group inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.22)] transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Start recruiting
            <ArrowUpRight className="h-4 w-4 transition-transform duration-150 group-hover:-translate-y-px group-hover:translate-x-px" aria-hidden />
          </Link>
          <Link
            href="/#how-it-works"
            className="press inline-flex h-12 items-center rounded-xl border border-border bg-card/50 px-6 text-sm font-medium text-foreground backdrop-blur transition-colors duration-150 hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            See how it works
          </Link>
        </motion.div>
      </motion.div>

    </section>
  )
}
