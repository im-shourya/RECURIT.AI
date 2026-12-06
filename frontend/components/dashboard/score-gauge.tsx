'use client'

import { motion, useReducedMotion } from 'framer-motion'

const SEGMENTS = 19
const SWEEP = 200 // degrees: a shallow bowl, just past a half circle
const START = 180 - (SWEEP - 180) / 2 // measured clockwise from 3 o'clock, SVG style

/**
 * A segmented arc gauge for a 0–100 score, in the accent. The filled
 * segments light up one after another.
 */
export function ScoreGauge({ value, label }: { value: number; label: string }) {
  const reduced = useReducedMotion()
  const lit = Math.round((Math.min(Math.max(value, 0), 100) / 100) * SEGMENTS)

  return (
    <div className="relative mx-auto aspect-[200/124] w-full max-w-[300px]">
      <svg viewBox="0 0 200 124" className="h-full w-full" role="img" aria-label={`${label}: ${value}%`}>
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const a = ((START + (i / (SEGMENTS - 1)) * SWEEP) * Math.PI) / 180
          const on = i < lit
          return (
            <motion.line
              key={i}
              x1={100 + Math.cos(a) * 62}
              y1={100 + Math.sin(a) * 62}
              x2={100 + Math.cos(a) * 88}
              y2={100 + Math.sin(a) * 88}
              strokeWidth={11}
              strokeLinecap="round"
              stroke={on ? 'var(--primary)' : 'var(--muted)'}
              // Lit segments brighten towards the end of the arc.
              strokeOpacity={on ? 0.4 + 0.6 * (i / Math.max(lit - 1, 1)) : 1}
              initial={reduced || !on ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25, delay: i * 0.025 }}
            />
          )
        })}
      </svg>
      <div className="absolute inset-x-0 top-[66%] flex -translate-y-1/2 flex-col items-center">
        <span className="text-4xl font-semibold tracking-tight tabular-nums text-foreground">{value}%</span>
        <span className="mt-1 text-xs text-muted-foreground">{label}</span>
      </div>
    </div>
  )
}
