'use client'

import { useEffect, useRef } from 'react'

export type OrbState = 'idle' | 'speaking' | 'listening' | 'thinking'

const DOTS = 280
const GOLDEN = Math.PI * (3 - Math.sqrt(5))

// Even spread of points over a sphere (Fibonacci lattice).
const POINTS = Array.from({ length: DOTS }, (_, i) => {
  const y = 1 - (i / (DOTS - 1)) * 2
  const r = Math.sqrt(1 - y * y)
  const t = GOLDEN * i
  return { x: Math.cos(t) * r, y, z: Math.sin(t) * r, seed: i * 12.9898 }
})

function rgb(color: string): [number, number, number] {
  const hex = color.replace('#', '')
  if (/^[0-9a-f]{6}$/i.test(hex)) {
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number]
  }
  return [244, 244, 245] // off-white ink, if the theme value is not plain hex
}

/**
 * The interviewer's presence: a sphere of dots that turns slowly and ripples
 * with the voice. `getLevel` returns 0..1 (the interviewer's audio while it
 * speaks, the candidate's mic while it listens) and is read every frame, so
 * audio never re-renders React.
 */
export function AiOrb({ state, getLevel }: { state: OrbState; getLevel: () => number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(state)
  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // Drawn in ink, like the landing glyphs; cobalt is kept for the candidate.
    const color = getComputedStyle(canvas).getPropertyValue('--foreground').trim() || '#F4F4F5'
    const [r0, g0, b0] = rgb(color)

    let frame = 0
    let angle = 0
    let smooth = 0
    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1
      const size = canvas.clientWidth
      // Check both sides: a fresh canvas is 300x150, so width alone can already match.
      if (canvas.width !== size * dpr || canvas.height !== size * dpr) {
        canvas.width = canvas.height = size * dpr
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, size, size)

      const s = stateRef.current
      const target = s === 'idle' ? 0 : s === 'thinking' ? 0.25 + 0.15 * Math.sin(now / 400) : getLevel()
      // The interviewer's voice moves the orb; the candidate's only makes it glow a little.
      const gain = s === 'listening' ? 0.3 : 1
      smooth += (Math.min(1, Math.max(0, target)) * gain - smooth) * 0.15
      const t = now / 1000
      if (!reduced) angle += s === 'speaking' ? 0.006 + smooth * 0.02 : 0.003

      const cx = size / 2
      const base = size * 0.3
      // Soft halo that breathes with the voice.
      const halo = ctx.createRadialGradient(cx, cx, base * 0.2, cx, cx, Math.min(cx, base * (1.35 + smooth * 0.3)))
      halo.addColorStop(0, `rgba(${r0},${g0},${b0},${0.18 + smooth * 0.3})`)
      halo.addColorStop(1, `rgba(${r0},${g0},${b0},0)`)
      ctx.fillStyle = halo
      ctx.fillRect(0, 0, size, size)

      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      ctx.fillStyle = `rgb(${r0},${g0},${b0})`
      for (const p of POINTS) {
        const x = p.x * cos - p.z * sin
        const z = p.x * sin + p.z * cos
        // Each dot pushes out by its own wave, so speech reads as ripples, not a balloon.
        const wave = reduced ? 0 : Math.sin(t * 6 + p.seed) * 0.5 + 0.5
        const r = base * (1 + smooth * 0.22 * wave)
        const depth = (z + 1) / 2 // 0 back .. 1 front
        ctx.globalAlpha = 0.18 + depth * 0.7 * (reduced ? 0.6 + smooth * 0.4 : 1)
        ctx.beginPath()
        ctx.arc(cx + x * r, cx + p.y * r, 0.8 + depth * 1.8, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.globalAlpha = 1
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [getLevel])

  return <canvas ref={canvasRef} className="aspect-square w-full max-w-[22rem] lg:max-h-[42vh] lg:w-auto" aria-hidden />
}
