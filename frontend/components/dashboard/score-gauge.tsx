'use client'

import { motion, useReducedMotion } from 'framer-motion'

const SEGMENTS = 28
const SWEEP = 240 // degrees, open at the bottom
const START = 90 + (360 - SWEEP) / 2 // measured clockwise from 3 o'clock, SVG style

/**
 * A segmented arc gauge for a 0–100 score. Violet, because the score comes
 * from the AI interview. The filled segments light up one after another.
 */
export function ScoreGauge({ value, label }: { value: number; label: string }) {
  const reduced = useReducedMotion()
  const lit = Math.round((Math.min(Math.max(value, 0), 100) / 100) * SEGMENTS)

  return (
    <div className="relative mx-auto aspect-[4/3] w-full max-w-[260px]">
      <svg viewBox="0 0 200 160" className="h-full w-full" role="img" aria-label={`${label}: ${value}%`}>
        {Array.from({ length: SEGMENTS }, (_, i) => {
          const a = ((START + (i / (SEGMENTS - 1)) * SWEEP) * Math.PI) / 180
          const on = i < lit
          return (
            <motion.line
              key={i}
              x1={100 + Math.cos(a) * 70}
              y1={95 + Math.sin(a) * 70}
              x2={100 + Math.cos(a) * 84}
              y2={95 + Math.sin(a) * 84}
              strokeWidth={6}
              strokeLinecap="round"
              stroke={on ? 'var(--ai)' : 'var(--muted)'}
              // Lit segments brighten towards the end of the arc.
              strokeOpacity={on ? 0.45 + 0.55 * (i / Math.max(lit - 1, 1)) : 1}
              initial={reduced || !on ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.25, delay: i * 0.025 }}
            />
          )
        })}
      </svg>
      <div className="absolute inset-x-0 top-[59%] flex -translate-y-1/2 flex-col items-center">
        <span className="font-mono text-3xl font-medium tabular-nums text-foreground">{value}%</span>
        <span className="mt-1 text-xs text-muted-foreground">{label}</span>
      </div>
    </div>
  )
}
