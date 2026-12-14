'use client'

import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/*
 * The interview room's floor: a low band of text glyphs along the bottom
 * edge, curving up towards the middle like a horizon, in the landing page's
 * terminal-terrain style. It shimmers slowly; while
 * the interviewer speaks it becomes the live waveform of its voice, drawn in
 * glyphs, and the candidate's voice stirs it gently. Loose grains drift just
 * above the surface. No glow, no mound.
 *
 * Canvas 2D: glyphs are drawn once into an atlas and stamped, ~30 fps,
 * paused off screen and in background tabs, one still frame under reduced
 * motion. Decorative only.
 */

const RAMP = "/|()1?jtfrxnuvczYUJCLQ0OZmwqpdbkhao*#MW&8%B@$" // lightest to heaviest
const DUST = ";:+~=-'"
const CW = 8 // cell width and height, px: room around each glyph keeps them legible
const CH = 13
const FRAME_MS = 33

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

// Seeded value noise: cheap enough to sample for every cell, every frame.
const TABLE = (() => {
  const t = new Float32Array(512)
  let s = 1234567
  for (let i = 0; i < 512; i++) {
    s = (s * 1664525 + 1013904223) >>> 0
    t[i] = s / 4294967296
  }
  return t
})()
const nh = (i: number, j: number, k: number) => TABLE[(i * 73 + j * 151 + k * 211) & 511]
function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
  let fx = x - xi, fy = y - yi, fz = z - zi
  fx = fx * fx * (3 - 2 * fx)
  fy = fy * fy * (3 - 2 * fy)
  fz = fz * fz * (3 - 2 * fz)
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  const x0 = lerp(nh(xi, yi, zi), nh(xi + 1, yi, zi), fx)
  const x1 = lerp(nh(xi, yi + 1, zi), nh(xi + 1, yi + 1, zi), fx)
  const x2 = lerp(nh(xi, yi, zi + 1), nh(xi + 1, yi, zi + 1), fx)
  const x3 = lerp(nh(xi, yi + 1, zi + 1), nh(xi + 1, yi + 1, zi + 1), fx)
  return lerp(lerp(x0, x1, fy), lerp(x2, x3, fy), fz)
}

export function GlyphFloor({
  speaking,
  getLevel,
  getWave,
  className,
}: {
  /** The interviewer is talking: the band shows its voice. */
  speaking: boolean
  /** 0..1: the interviewer's voice while it speaks, otherwise the microphone. */
  getLevel: () => number
  /** The interviewer's voice as time-domain bytes (128 = silence), or null. */
  getWave?: () => Uint8Array | null
  className?: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const speakingRef = useRef(speaking)
  const levelRef = useRef(getLevel)
  const waveRef = useRef(getWave)
  useEffect(() => {
    speakingRef.current = speaking
    levelRef.current = getLevel
    waveRef.current = getWave
  }, [speaking, getLevel, getWave])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const chars = RAMP + DUST
    const atlas = document.createElement('canvas')
    let dpr = 1, W = 0, H = 0, cols = 0, rows = 0, aw = 0, ah = 0
    let ink = '#F4F4F5', accent = '#2868F6'
    let family = 'ui-monospace, SFMono-Regular, Menlo, monospace'
    let L = 0, Lv = 0 // the voice level, on a spring, so the band heaves rather than jumps
    let shape = new Float32Array(0) // the waveform across the width, eased frame to frame
    let T = 0, last = 0, raf = 0, visible = true

    const buildAtlas = () => {
      aw = Math.ceil(CW * dpr) + 2
      ah = Math.ceil(CH * dpr) + 2
      atlas.width = aw * chars.length
      atlas.height = ah * 2 // row 0 ink, row 1 accent
      const a = atlas.getContext('2d')
      if (!a) return
      a.clearRect(0, 0, atlas.width, atlas.height)
      a.textAlign = 'center'
      a.textBaseline = 'middle'
      a.font = `500 ${(CH * dpr * 0.82).toFixed(1)}px ${family}`
      ;[ink, accent].forEach((colour, row) => {
        a.fillStyle = colour
        for (let i = 0; i < chars.length; i++) a.fillText(chars[i], i * aw + aw / 2, row * ah + ah / 2)
      })
    }
    const readColors = () => {
      const css = getComputedStyle(document.documentElement)
      ink = css.getPropertyValue('--foreground').trim() || ink
      accent = css.getPropertyValue('--primary').trim() || accent
      // The app's mono face (Geist Mono) when it is loaded, for crisp, even glyphs.
      const mono = getComputedStyle(document.body).getPropertyValue('--font-geist-mono').trim()
      if (mono) family = `${mono}, ui-monospace, monospace`
      buildAtlas()
    }
    const layout = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      W = canvas.clientWidth
      H = canvas.clientHeight
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      cols = Math.ceil(W / CW) + 1
      rows = Math.ceil(H / CH)
      buildAtlas()
    }

    // Height of the band at column i, in px: low drifts moving with slow
    // noise, plus the voice's waveform while the interviewer speaks.
    const heightAt = (i: number, x: number) => {
      const d = Math.abs(x - W / 2) / W // 0 in the middle, 0.5 at the edges
      // A curved horizon: the band rises towards the middle like the top of a globe.
      const arc = Math.sqrt(Math.max(0, 1 - (2 * d) ** 2))
      const base = H * (0.08 + 0.27 * arc + 0.08 * noise3(x * 0.012, T * 0.35, 8.1))
      const swell = H * 0.1 * clamp01(L) * (1 - d) // the candidate's voice lifts it a little
      return base + swell + (shape[i] ?? 0) * H * 0.62
    }

    // Spread the waveform across the columns: amplitude per column, smoothed
    // over neighbours, eased towards the new frame so it flows rather than flickers.
    const updateShape = () => {
      if (shape.length !== cols) shape = new Float32Array(cols)
      const data = speakingRef.current ? waveRef.current?.() : null
      for (let i = 0; i < cols; i++) {
        let target = 0
        if (data && data.length) {
          const at = (i / Math.max(1, cols - 1)) * (data.length - 1)
          let sum = 0
          for (let k = -2; k <= 2; k++) {
            const v = data[Math.min(data.length - 1, Math.max(0, Math.round(at) + k))]
            sum += Math.abs(v - 128) / 128
          }
          // Taller in the middle, so the waveform reads as one shape rising out of the band.
          target = Math.min(1, (sum / 5) * 3.2) * (0.35 + 0.65 * Math.sin((i / Math.max(1, cols - 1)) * Math.PI))
        }
        shape[i] += (target - shape[i]) * 0.35
      }
    }

    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      const N = RAMP.length
      const wave = speakingRef.current ? clamp01(L * 1.6) : 0
      updateShape()
      const tz = T * 1.5
      const yb = H - CH / 2
      const glyphW = aw, glyphH = ah
      for (let i = 0; i < cols; i++) {
        const x = i * CW
        const hr = (heightAt(i, x) + (noise3(i * 0.9, tz * 1.4, 9.1) - 0.5) * CH * 0.7) / CH
        const top = Math.min(rows - 1, Math.ceil(hr) + 3)
        for (let j = 0; j <= top; j++) {
          const y = yb - j * CH
          const n = clamp01((noise3(i * 1.73, j * 1.37 + 20, tz) - 0.5) * 1.7 + 0.5)
          let idx: number, alpha: number, row = 0
          if (hr > j - 0.12) {
            // Brightest and densest along the surface, settling into a quiet interior,
            // so the band reads as a crest of characters rather than a solid block.
            const depth = Math.max(0, hr - j)
            const crest = Math.exp(-depth / 2.4)
            // The interior is sparse: about half its cells stay empty, which keeps it airy.
            if (crest < 0.4 && n < 0.48) continue
            const density = clamp01(0.18 + 0.52 * crest + 0.38 * (n - 0.5))
            idx = Math.min(N - 1, Math.floor(density * N))
            alpha = (0.1 + 0.6 * crest) * (0.85 + 0.3 * (n - 0.5))
            // A few cells on the crest catch the accent while the voice is loud.
            if (wave > 0.2 && crest > 0.55 && nh(i, j, Math.floor(T * 4)) > 0.86) row = 1
          } else {
            // Loose grains just above the surface.
            const over = j - hr
            if (over > 2.6 || hr < 0.55 || nh(i, j, Math.floor(tz * 2.2)) < 0.972) continue
            idx = N + ((i * 7 + j * 3) % DUST.length)
            alpha = 0.3
          }
          ctx.globalAlpha = alpha
          ctx.drawImage(atlas, idx * glyphW, row * glyphH, glyphW, glyphH,
            Math.round((x - CW / 2) * dpr), Math.round((y - CH / 2) * dpr), glyphW, glyphH)
        }
      }
      ctx.globalAlpha = 1
    }

    const frame = (now: number) => {
      raf = 0
      if (!visible || document.hidden) return
      if (now - last >= FRAME_MS) {
        const dt = last ? Math.min(0.05, (now - last) / 1000) : FRAME_MS / 1000
        last = now
        T += dt
        const raw = clamp01(levelRef.current())
        const target = speakingRef.current ? Math.max(0.18, raw) : raw * 0.45
        Lv += (240 * (target - L) - 20 * Lv) * dt
        L += Lv * dt
        draw()
      }
      raf = requestAnimationFrame(frame)
    }
    const run = () => {
      if (reduced) {
        T = 1.2
        return draw()
      }
      if (!raf && visible && !document.hidden) {
        last = 0
        raf = requestAnimationFrame(frame)
      }
    }

    layout()
    readColors()
    run()
    document.fonts?.ready.then(readColors).catch(() => {})
    const ro = new ResizeObserver(() => {
      layout()
      if (reduced) draw()
    })
    ro.observe(canvas)
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      run()
    })
    io.observe(canvas)
    const mo = new MutationObserver(() => {
      readColors()
      if (reduced) draw()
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
