'use client'

import { useEffect, useRef } from 'react'

// Lightest to densest; deeper cells use denser glyphs.
const GLYPHS = '.·:;+?$#%@'
const CELL = 15
const TICK_MS = 80 // ~12 fps is plenty for a flicker
const FLICKER = 0.02 // share of cells redrawn per tick
const ACCENT = 0.15 // share of glyphs in cobalt

const HOVER_RADIUS = 4 // cells around the cursor
const HOVER_FADE = 0.06 // life lost per frame

type Cell = { x: number; y: number; depth: number }
type Spark = { x: number; y: number; life: number }

/**
 * Terminal-glyph terrain rising from both lower edges of the hero. The ridge
 * is laid out once per resize; afterwards only a few cells are redrawn per
 * tick, so the cost is a handful of fillText calls, not a full repaint.
 * Pauses off screen and in background tabs; one static frame under reduced
 * motion. Glyphs also flare up around the mouse cursor. Decorative only.
 */
export function DotField({ className, terrain = 1 }: { className?: string; terrain?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let cells: Cell[] = []
    let ink = '#F4F4F5'
    let accent = '#2868F6'
    let timer = 0
    let visible = true
    let disposed = false
    let frame = 0
    const terrainAt = new Map<string, Cell>()
    const sparks = new Map<string, Spark>()

    const readColors = () => {
      const css = getComputedStyle(document.documentElement)
      ink = css.getPropertyValue('--foreground').trim() || ink
      accent = css.getPropertyValue('--primary').trim() || accent
    }

    const paint = (c: Cell) => {
      const i = Math.min(GLYPHS.length - 1, Math.floor((c.depth * 0.85 + Math.random() * 0.3) * GLYPHS.length))
      ctx.clearRect(c.x, c.y - CELL, CELL, CELL)
      ctx.globalAlpha = 0.12 + c.depth * 0.55 * Math.random() + 0.1
      ctx.fillStyle = Math.random() < ACCENT ? accent : ink
      ctx.fillText(GLYPHS[i], c.x + CELL / 2, c.y)
    }

    const layout = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.font = `500 ${CELL - 3}px ui-monospace, "Geist Mono", monospace`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'bottom'

      const cols = Math.ceil(w / CELL)
      const rows = Math.ceil(h / CELL)
      const p = [Math.random() * 6, Math.random() * 6, Math.random() * 6, Math.random() * 6]
      cells = []
      terrainAt.clear()
      sparks.clear()
      for (let c = 0; c < cols; c++) {
        const t = c / Math.max(cols - 1, 1)
        const edge = Math.max(0, 1 - Math.min(t, 1 - t) * 3) // 1 at the edges, 0 by a third in
        const ridge = 0.55 + 0.25 * Math.sin(t * 13 + p[0]) + 0.12 * Math.sin(t * 31 + p[1]) + 0.08 * Math.sin(t * 57 + p[2])
        const hills = 0.14 * Math.max(0, Math.sin(t * Math.PI * 4 + p[3]))
        const height = Math.min(0.8, 0.04 + edge * 0.75 * ridge + hills)
        const filled = Math.floor(rows * height * terrain)
        for (let r = 0; r < filled; r++) {
          // Sparse at the ridge line, dense at the bottom.
          const depth = 1 - r / filled // r counts up from the bottom row
          if (Math.random() > 0.35 + depth * 0.6) continue
          const cell = { x: c * CELL, y: h - r * CELL, depth }
          cells.push(cell)
          terrainAt.set(`${cell.x},${cell.y}`, cell)
        }
      }
      ctx.clearRect(0, 0, w, h)
      cells.forEach(paint)
    }

    const tick = () => {
      const n = Math.ceil(cells.length * FLICKER)
      for (let i = 0; i < n; i++) paint(cells[(Math.random() * cells.length) | 0])
      ctx.globalAlpha = 1
    }

    // Glyphs flare up around the cursor, then fade back to the terrain (or nothing).
    const fade = () => {
      frame = 0
      sparks.forEach((sp, key) => {
        sp.life -= HOVER_FADE
        ctx.clearRect(sp.x, sp.y - CELL, CELL, CELL)
        if (sp.life <= 0) {
          sparks.delete(key)
          const under = terrainAt.get(key)
          if (under) paint(under)
          return
        }
        ctx.globalAlpha = sp.life * 0.7
        ctx.fillStyle = Math.random() < ACCENT * 2 ? accent : ink
        ctx.fillText(GLYPHS[(Math.random() * GLYPHS.length) | 0], sp.x + CELL / 2, sp.y)
      })
      ctx.globalAlpha = 1
      if (sparks.size) frame = requestAnimationFrame(fade)
    }

    const onPointer = (e: PointerEvent) => {
      if (reduced || e.pointerType !== 'mouse') return
      const rect = canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      if (mx < 0 || my < 0 || mx > rect.width || my > rect.height) return
      const h = canvas.clientHeight
      const col = Math.floor(mx / CELL)
      // Rows are anchored to the bottom edge, matching the terrain grid.
      const row = Math.floor((h - my) / CELL)
      for (let dc = -HOVER_RADIUS; dc <= HOVER_RADIUS; dc++) {
        for (let dr = -HOVER_RADIUS; dr <= HOVER_RADIUS; dr++) {
          const d = Math.hypot(dc, dr) / HOVER_RADIUS
          if (d > 1 || Math.random() > 1 - d * 0.7) continue
          const x = (col + dc) * CELL
          const y = h - (row + dr) * CELL
          const key = `${x},${y}`
          const life = 1 - d * 0.6
          if ((sparks.get(key)?.life ?? 0) < life) sparks.set(key, { x, y, life })
        }
      }
      if (!frame) frame = requestAnimationFrame(fade)
    }
    window.addEventListener('pointermove', onPointer, { passive: true })

    const start = () => {
      if (disposed || reduced || timer || !visible || document.hidden) return
      timer = window.setInterval(tick, TICK_MS)
    }
    const stop = () => {
      window.clearInterval(timer)
      timer = 0
    }

    readColors()
    layout()

    const resize = new ResizeObserver(() => layout())
    resize.observe(canvas)
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible) start()
      else stop()
    })
    io.observe(canvas)
    const onVisibility = () => (document.hidden ? stop() : start())
    document.addEventListener('visibilitychange', onVisibility)
    // Repaint in the new colours when the theme changes.
    const theme = new MutationObserver(() => {
      readColors()
      layout()
    })
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

    // Start after the page settles so the headline stays the first paint.
    const idle = window.requestIdleCallback?.(start) ?? window.setTimeout(start, 200)

    return () => {
      disposed = true
      stop()
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onPointer)
      window.cancelIdleCallback?.(idle)
      resize.disconnect()
      io.disconnect()
      theme.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [terrain])

  return <canvas ref={canvasRef} aria-hidden className={className} />
}
