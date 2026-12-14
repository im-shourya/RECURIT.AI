'use client'

import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/*
 * The landing page's terminal-glyph terrain as the interview room's floor:
 * dunes of characters rising from both lower edges, a valley in the middle so
 * nothing sits under the content. While the interviewer speaks, waves ripple
 * out from the middle with the loudness of its voice. Decorative only; about
 * 20 fps, paused off screen, one still frame under reduced motion.
 */

const GLYPHS = '.·:;+?$#%@' // lightest to densest
const CELL = 15
const FRAME_MS = 50

function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return s - Math.floor(s)
}

export function GlyphFloor({
  speaking,
  getLevel,
  className,
}: {
  speaking: boolean
  /** 0..1, the interviewer's voice; only read while speaking. */
  getLevel: () => number
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const speakingRef = useRef(speaking)
  const levelRef = useRef(getLevel)
  useEffect(() => {
    speakingRef.current = speaking
    levelRef.current = getLevel
  }, [speaking, getLevel])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let w = 0, h = 0, cols = 0, rows = 0
    let ridge: number[] = []
    let ink = '#F4F4F5', accent = '#2868F6'
    let energy = 0 // eases in and out so waves never start or stop abruptly
    let raf = 0, last = 0, visible = true
    const start = performance.now()

    const readColors = () => {
      const css = getComputedStyle(document.documentElement)
      ink = css.getPropertyValue('--foreground').trim() || ink
      accent = css.getPropertyValue('--primary').trim() || accent
    }
    const layout = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.font = `${CELL - 3}px ui-monospace, monospace`
      ctx.textAlign = 'center'
      cols = Math.ceil(w / CELL)
      rows = Math.ceil(h / CELL)
      // Rows of terrain per column: high at both edges, low in the middle, a little rough.
      ridge = Array.from({ length: cols }, (_, c) => {
        const x = cols > 1 ? c / (cols - 1) : 0.5
        const edge = Math.pow(Math.abs(x - 0.5) * 2, 2.2)
        const rough = 0.5 + 0.5 * Math.sin(c * 0.37) * Math.cos(c * 0.13)
        return rows * (0.18 + 0.62 * edge + 0.12 * rough)
      })
    }

    const draw = (now: number) => {
      ctx.clearRect(0, 0, w, h)
      const t = (now - start) / 1000
      const target = speakingRef.current ? Math.max(0.25, Math.min(1, levelRef.current())) : 0
      energy += (target - energy) * 0.18
      const cx = w / 2
      for (let c = 0; c < cols; c++) {
        const top = rows - ridge[c]
        for (let r = Math.max(0, Math.floor(top) - 6); r < rows; r++) {
          const x = c * CELL + CELL / 2
          const y = r * CELL + CELL
          const depth = Math.max(0, Math.min(1, (r - top) / Math.max(1, ridge[c])))
          // A ring of waves travelling outward from the bottom centre.
          const dist = Math.hypot(x - cx, (h - y) * 2.2)
          const wave = energy * Math.max(0, Math.sin(dist / 26 - t * 7)) * Math.exp(-dist / (w * 0.45))
          const v = depth * 0.75 + wave * 0.9
          if (v < 0.04) continue
          const jitter = hash(c, r + Math.floor(t * 3)) * 0.25 // a slow flicker, like the landing terrain
          const i = Math.min(GLYPHS.length - 1, Math.floor((v * 0.85 + jitter) * GLYPHS.length))
          ctx.globalAlpha = Math.min(0.85, 0.08 + v * 0.55)
          ctx.fillStyle = wave > 0.35 || hash(c, r) < 0.1 ? accent : ink
          ctx.fillText(GLYPHS[i], x, y)
        }
      }
      ctx.globalAlpha = 1
    }

    const frame = (now: number) => {
      raf = 0
      if (!visible || document.hidden) return
      if (now - last >= FRAME_MS) {
        last = now
        draw(now)
      }
      raf = requestAnimationFrame(frame)
    }
    const run = () => {
      if (reduced) return draw(start)
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame)
    }

    readColors()
    layout()
    run()
    const ro = new ResizeObserver(() => {
      layout()
      if (reduced) draw(start)
    })
    ro.observe(canvas)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      run()
    })
    io.observe(canvas)
    const mo = new MutationObserver(() => {
      readColors()
      if (reduced) draw(start)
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

  return <canvas ref={canvasRef} aria-hidden="true" className={cn('pointer-events-none block', className)} />
}
