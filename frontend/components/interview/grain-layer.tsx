'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

/*
 * Grains that rise from the glyph floor into a word: the word's letters are
 * sampled into points, a grain flies from the bottom of the screen to each
 * point on a curve, and the word sharpens in as they land. One fixed canvas
 * over the page, drawn only while grains are in flight. Nothing under reduced
 * motion. Decorative only.
 */

export type GrainLayerHandle = {
  /** Sends grains into `el`'s text; returns the ms until they land (0 = none sent). */
  launch: (el: HTMLElement) => number
}

type Grain = { sx: number; sy: number; cx: number; cy: number; tx: number; ty: number; t0: number; dur: number }

const STEP = 2.2 // px between sampled points on a letter
const PER_WORD = 36 // grains per word, at most
const FLOOR = 0.14 // the share of the viewport, from the bottom, grains start in

export const GrainLayer = forwardRef<GrainLayerHandle, { className?: string }>(function GrainLayer({ className }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const grains = useRef<Grain[]>([])
  const raf = useRef(0)
  const reduced = useRef(false)
  const sampler = useRef<CanvasRenderingContext2D | null>(null)
  const ink = useRef('#F4F4F5')

  useEffect(() => {
    reduced.current = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    sampler.current = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const canvas = canvasRef.current
    const resize = () => {
      if (!canvas) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(window.innerWidth * dpr)
      canvas.height = Math.round(window.innerHeight * dpr)
    }
    resize()
    window.addEventListener('resize', resize)
    return () => {
      window.removeEventListener('resize', resize)
      cancelAnimationFrame(raf.current)
    }
  }, [])

  const frame = () => {
    raf.current = 0
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const dpr = canvas.width / window.innerWidth
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
    ctx.fillStyle = ink.current
    ctx.strokeStyle = ink.current
    ctx.lineWidth = 1
    const now = performance.now() / 1000
    const pos = (g: Grain, t: number) => {
      const u = Math.min(1, Math.max(0, (t - g.t0) / g.dur))
      const e = 1 - Math.pow(1 - Math.pow(u, 1.4), 2.3) // quick start, soft landing
      const a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e
      return [a * g.sx + b * g.cx + c * g.tx, a * g.sy + b * g.cy + c * g.ty]
    }
    grains.current = grains.current.filter((g) => now < g.t0 + g.dur + 0.12)
    for (const g of grains.current) {
      if (now < g.t0) continue
      const landed = now >= g.t0 + g.dur
      const [x, y] = pos(g, now)
      if (!landed) {
        const [px, py] = pos(g, now - 0.014)
        ctx.globalAlpha = 0.28
        ctx.beginPath()
        ctx.moveTo(px, py)
        ctx.lineTo(x, y)
        ctx.stroke()
      }
      ctx.globalAlpha = landed ? Math.max(0, 1 - (now - g.t0 - g.dur) / 0.12) : 1
      ctx.fillRect(x - 1, y - 1, 2, 2)
    }
    ctx.globalAlpha = 1
    if (grains.current.length) raf.current = requestAnimationFrame(frame)
  }

  useImperativeHandle(ref, () => ({
    launch(el) {
      const s = sampler.current
      if (reduced.current || !s) return 0
      const r = el.getBoundingClientRect()
      const text = el.textContent ?? ''
      if (!r.width || !text.trim()) return 0
      ink.current = getComputedStyle(document.documentElement).getPropertyValue('--foreground').trim() || ink.current

      // The word's letters as points, sampled at STEP px.
      const cs = getComputedStyle(el)
      const sw = Math.ceil(r.width / STEP) + 2, sh = Math.ceil(r.height / STEP) + 2
      s.canvas.width = sw
      s.canvas.height = sh
      s.setTransform(1 / STEP, 0, 0, 1 / STEP, 1, 1)
      s.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      s.textBaseline = 'middle'
      s.fillStyle = '#000'
      s.fillText(text, 0, r.height / 2)
      const data = s.getImageData(0, 0, sw, sh).data
      const pts: number[] = []
      for (let py = 0; py < sh; py++)
        for (let px = 0; px < sw; px++)
          if (data[(py * sw + px) * 4 + 3] > 78) pts.push(r.left + (px - 0.5) * STEP, r.top + (py - 0.5) * STEP)
      const n = pts.length / 2
      if (!n) return 0

      const now = performance.now() / 1000
      const H = window.innerHeight, W = window.innerWidth
      const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5
      const count = Math.min(PER_WORD, n)
      let latest = 0
      for (let k = 0; k < count; k++) {
        const q = Math.floor(((k + Math.random()) / count) * n)
        const tx = pts[q * 2], ty = pts[q * 2 + 1]
        const sx = Math.min(W, Math.max(0, r.left + r.width / 2 + gauss() * W * 0.08))
        const sy = H - Math.random() * H * FLOOR
        const lead = (tx - r.left) / Math.max(1, r.width)
        const t0 = now + lead * 0.1 + Math.random() * 0.16
        const dur = 0.32 + (Math.hypot(tx - sx, ty - sy) / H) * 0.22 + Math.random() * 0.06
        latest = Math.max(latest, t0 + dur - now)
        grains.current.push({
          sx, sy, tx, ty, t0, dur,
          cx: sx + (tx - sx) * (0.2 + 0.24 * Math.random()) + gauss() * 6,
          cy: ty + (sy - ty) * (0.02 + 0.12 * Math.random()) + gauss() * 6,
        })
      }
      if (!raf.current) raf.current = requestAnimationFrame(frame)
      return Math.round(latest * 1000)
    },
  }))

  return <canvas ref={canvasRef} aria-hidden="true" className={className ?? 'pointer-events-none fixed inset-0 z-30 size-full'} />
})
