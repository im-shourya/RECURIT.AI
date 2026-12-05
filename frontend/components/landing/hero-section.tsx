'use client'

import { useRef } from 'react'
import { motion, useScroll, useTransform, useReducedMotion } from 'framer-motion'
import Link from 'next/link'
import { ArrowUpRight, ChevronDown } from 'lucide-react'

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
      <DotField className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] w-full [mask-image:linear-gradient(to_top,black_35%,transparent)]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 ambient-glow opacity-80" />

      <motion.div
        style={stage}
        className="relative w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center"
      >
        <motion.p
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: appleOut }}
          className="mx-auto mb-8 inline-flex items-center gap-2 rounded-full border border-border bg-card/60 px-3.5 py-1.5 text-xs text-muted-foreground backdrop-blur"
        >
          <span aria-hidden className="size-1.5 rounded-full bg-ai shadow-[0_0_8px_var(--ai)]" />
          AI-assisted hiring for companies and teams of any size
        </motion.p>

        {/* Each word rises out of a soft blur, one after the other */}
        <h1 className="hero-title text-foreground mb-6">
          {HEADLINE.map(({ word, accent }, i) => (
            <motion.span
              key={word}
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
              transition={{ duration: 0.6, delay: 0.1 + i * 0.06, ease: appleOut }}
              className={accent ? 'inline-block text-gradient' : 'inline-block'}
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
            className="press group inline-flex h-12 items-center justify-center gap-1.5 rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.22),var(--glow-primary)] transition-colors duration-150 hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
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

      {/* Scroll cue — a real control, not decoration: it takes you to the
          pipeline story, and fades as you scroll past the hero. */}
      <motion.div
        style={prefersReducedMotion ? {} : { opacity }}
        className="absolute bottom-8 left-1/2 -translate-x-1/2"
      >
        <button
          type="button"
          onClick={() =>
            document.getElementById('pipeline')?.scrollIntoView({
              behavior: prefersReducedMotion ? 'auto' : 'smooth',
            })
          }
          aria-label="Scroll to how a drive works"
          className="flex size-11 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <ChevronDown className="size-5 animate-scroll-cue" aria-hidden="true" />
        </button>
      </motion.div>
    </section>
  )
}
