'use client'

import { useLayoutEffect, useRef } from 'react'
import { animate, useReducedMotion } from 'framer-motion'

import { appleOut } from '@/components/landing/motion'

export function formatCount(n: number, suffix = '') {
  return `${Math.round(n).toLocaleString('en-US')}${suffix}`
}

/**
 * A number that counts up from zero once, writing the DOM directly so the
 * animation never re-renders React. Renders the final value on the server and
 * for anyone who prefers reduced motion.
 */
export function CountUp({ value, suffix = '', className }: { value: number; suffix?: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion()

  useLayoutEffect(() => {
    const el = ref.current
    if (!el || reduced) return
    const controls = animate(0, value, {
      duration: 0.8,
      ease: appleOut,
      onUpdate: (v) => {
        el.textContent = formatCount(v, suffix)
      },
    })
    return () => controls.stop()
  }, [value, suffix, reduced])

  return (
    <span ref={ref} className={className}>
      {formatCount(value, suffix)}
    </span>
  )
}
