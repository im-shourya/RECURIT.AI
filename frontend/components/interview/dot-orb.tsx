'use client'

import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'
import type { OrbState } from './ai-orb'

/*
 * The interviewer as a sphere of dots that turns slowly. Each state lights the
 * dots with its own pattern:
 *   speaking  - a fast chase around the sphere that swells with the voice
 *   listening - a band scanning up and down, brighter as the candidate talks
 *   thinking  - two lights drifting over the surface
 *   idle      - a slow chase
 * Lit dots take the accent colour, the rest the ink colour, both read from
 * the theme. On mount the sphere assembles, top dots first. No glow.
 * Canvas 2D; paused off screen; still under reduced motion.
 */

const RINGS = 16
const TAU = Math.PI * 2
const PROGRAM: Record<OrbState, number> = { idle: 0, thinking: 1, listening: 2, speaking: 3 }

type Dot = { x: number; y: number; z: number; seed: number }
const ASSEMBLE_S = 0.9
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3)

function mulberry32(a: number) {
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Rings of dots, fewer near the poles, so the sphere looks evenly filled.
const DOTS: Dot[] = (() => {
  const rand = mulberry32(7)
  const out: Dot[] = []
  for (let k = 0; k < RINGS; k++) {
    const y = 1 - ((k + 0.5) / RINGS) * 2
    const r = Math.sqrt(1 - y * y)
    const m = Math.max(4, Math.round(30 * r))
    for (let j = 0; j < m; j++) {
      const a = (j / m) * TAU + k * 0.35
      out.push({ x: Math.cos(a) * r, y, z: Math.sin(a) * r, seed: rand() * TAU })
    }
  }
  return out
})()
const N = DOTS.length

function rgb(css: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(css).trim()
  return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback
}

export function DotOrb({
  state,
  getLevel,
  pulse = 0,
  className,
}: {
  state: OrbState
  /** 0..1: the interviewer's voice while it speaks, otherwise the microphone. */
  getLevel: () => number
  /** Change it (e.g. the message count) to make the sphere swell once, as a message leaves it. */
  pulse?: number
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(state)
  const levelRef = useRef(getLevel)
  const pulseRef = useRef(pulse)
  useEffect(() => {
    stateRef.current = state
    levelRef.current = getLevel
    pulseRef.current = pulse
  }, [state, getLevel, pulse])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const lit = new Float32Array(N)
    const X = new Float32Array(N), Y = new Float32Array(N), Rr = new Float32Array(N), A = new Float32Array(N), D = new Float32Array(N)
    const order = Array.from({ length: N }, (_, i) => i)
    const weight = [1, 0, 0, 0] // eases between lighting programs instead of switching hard
    let ink = '#F4F4F5'
    let accent = '#2868F6'
    let size = 0
    let time = 1.2
    let age = reduced ? ASSEMBLE_S : 0 // seconds since mount, for the assembly
    let rot = 0
    let seenPulse = pulseRef.current
    let popAt = -9 // age of the last swell
    let last = performance.now()
    let raf = 0
    let visible = true

    const readColors = () => {
      ink = rgb('--foreground', ink)
      accent = rgb('--primary', accent)
    }
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      size = canvas.clientWidth
      canvas.width = Math.round(size * dpr)
      canvas.height = Math.round(size * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }

    const draw = (dt: number) => {
      ctx.clearRect(0, 0, size, size)
      const s = stateRef.current
      const level = Math.max(0, Math.min(1, levelRef.current()))
      time += dt
      age += dt
      const k = Math.min(1, age / ASSEMBLE_S)
      if (pulseRef.current !== seenPulse) {
        seenPulse = pulseRef.current
        popAt = age
      }
      const pop = Math.exp(-(age - popAt) * 7) // 1 right after a message, fading to 0
      rot += (s === 'thinking' ? 0.9 : 0.35) * dt
      const prog = PROGRAM[s]
      for (let q = 0; q < 4; q++) {
        const d = (q === prog ? 1 : 0) - weight[q]
        const step = dt / 0.35
        weight[q] += Math.abs(d) <= step ? d : d > 0 ? step : -step
      }

      const R = size * 0.42 * (1 + (s === 'speaking' ? level * 0.07 : 0) + pop * 0.08)
      const c0 = size / 2
      const cy = Math.cos(rot), sy = Math.sin(rot)
      const tilt = 0.35, ct = Math.cos(tilt), st = Math.sin(tilt)
      const decay = Math.exp(-dt / 0.5)
      const chase = (time * (s === 'speaking' ? 480 : 300)) % N
      const a1 = time * 0.8, b1 = Math.sin(time * 0.5) * 0.9
      const a2 = time * 0.55 + 2.1, b2 = Math.cos(time * 0.42) * 0.9
      const f1 = [Math.cos(b1) * Math.cos(a1), Math.sin(b1), Math.cos(b1) * Math.sin(a1)]
      const f2 = [Math.cos(b2) * Math.cos(a2), Math.sin(b2), Math.cos(b2) * Math.sin(a2)]
      const band = Math.sin(time * 2.2)
      const gain = s === 'idle' ? 0.6 : s === 'listening' || s === 'speaking' ? 0.55 + level * 0.6 : 1

      for (let n = 0; n < N; n++) {
        const { x, y, z, seed } = DOTS[n]
        let pulse = 0
        const chaseDist = (h: number, width: number) => {
          let dd = Math.abs(n - h)
          if (dd > N - dd) dd = N - dd
          return Math.max(0, 1 - dd / width)
        }
        if (weight[0] > 0.001) pulse = Math.max(pulse, chaseDist(chase, 16) ** 2 * weight[0])
        if (weight[1] > 0.001) {
          const v = Math.max(0, (x * f1[0] + y * f1[1] + z * f1[2] - 0.72) / 0.28, (x * f2[0] + y * f2[1] + z * f2[2] - 0.72) / 0.28)
          pulse = Math.max(pulse, v * v * weight[1])
        }
        if (weight[2] > 0.001) {
          const e = y - band
          pulse = Math.max(pulse, Math.max(0, 1 - (e * e) / 0.02) ** 2 * weight[2])
        }
        if (weight[3] > 0.001) pulse = Math.max(pulse, chaseDist(chase, 22) ** 2 * weight[3])
        lit[n] = Math.max(lit[n] * decay, pulse * gain, pop * 0.6)

        // Each dot grows in place, top of the sphere first.
        const grown = easeOut(Math.max(0, Math.min(1, k * 1.6 - 0.6 * ((1 - y) / 2))))
        const x1 = x * cy + z * sy, z1 = -x * sy + z * cy
        const y2 = y * ct - z1 * st, z2 = y * st + z1 * ct
        const f = 2.8 / (2.8 - z2), depth = (z2 + 1) / 2
        X[n] = c0 + x1 * R * f * grown
        Y[n] = c0 - y2 * R * f * grown
        D[n] = depth
        Rr[n] = ((size / 190) * (0.45 + 0.75 * depth) * f + 0.9 * lit[n]) * (0.4 + 0.6 * grown)
        A[n] = Math.min(1, 0.1 + 0.035 * Math.sin(seed + time * 1.6) + 0.32 * depth * depth + 0.75 * lit[n]) * grown
      }
      order.sort((p, q) => D[p] - D[q]) // back to front
      for (const n of order) {
        ctx.globalAlpha = A[n]
        ctx.fillStyle = lit[n] > 0.35 ? accent : ink
        ctx.beginPath()
        ctx.arc(X[n], Y[n], Rr[n], 0, TAU)
        ctx.fill()
      }
      ctx.globalAlpha = 1
    }

    const frame = (now: number) => {
      raf = 0
      if (!visible || document.hidden) return
      draw(Math.min(0.05, (now - last) / 1000))
      last = now
      raf = requestAnimationFrame(frame)
    }
    const run = () => {
      if (reduced) return draw(0)
      if (!raf && visible && !document.hidden) {
        last = performance.now()
        raf = requestAnimationFrame(frame)
      }
    }

    readColors()
    resize()
    run()
    const ro = new ResizeObserver(() => {
      resize()
      if (reduced) draw(0)
    })
    ro.observe(canvas)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      run()
    })
    io.observe(canvas)
    const mo = new MutationObserver(() => {
      readColors()
      if (reduced) draw(0)
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    document.addEventListener('visibilitychange', run)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      mo.disconnect()
      document.removeEventListener('visibilitychange', run)
    }
  }, [])

  return <canvas ref={canvasRef} aria-hidden="true" className={cn('aspect-square', className)} />
}
