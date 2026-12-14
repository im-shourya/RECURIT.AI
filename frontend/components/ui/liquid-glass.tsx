'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { cn } from '@/lib/utils'

/*
 * Liquid glass: a surface that refracts what is behind it, like a lens.
 *
 * Each instance renders its own SVG filter, a displacement map built from the
 * signed distance to the element's rounded edge: content near the rim is bent
 * and the middle is gently magnified, with a faint chromatic fringe. Only
 * Chromium can use an SVG filter inside backdrop-filter; elsewhere the
 * .glass CSS (blur + saturate, rim and glow) is used unchanged.
 */

const SUPPORTS_REFRACTION =
  typeof navigator !== 'undefined' &&
  !!(navigator as Navigator & { userAgentData?: { brands?: { brand: string }[] } })
    .userAgentData?.brands?.some((b) => b.brand === 'Chromium')

const RIM_RATIO = 0.3 // refracting rim, as a share of the short side
const MAGNIFY = 0.22 // how much the thick middle magnifies (0 = flat)

function displacementMap(w: number, h: number, radius: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const img = ctx.createImageData(w, h)

  const r = Math.min(radius, w / 2, h / 2)
  const hx = w / 2 - r
  const hy = h / 2 - r
  const short = Math.min(w, h)
  const rim = Math.max(short * RIM_RATIO, 8)
  const sx = Math.max(w / 2 - short / 2, 0)
  const sy = Math.max(h / 2 - short / 2, 0)

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Signed distance to the rounded rect (negative inside) and the edge normal.
      const px = x + 0.5 - w / 2
      const py = y + 0.5 - h / 2
      const qx = Math.abs(px) - hx
      const qy = Math.abs(py) - hy
      const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r
      let nx = 0
      let ny = 0
      if (qx > 0 && qy > 0) {
        const len = Math.hypot(qx, qy) || 1
        nx = (qx / len) * Math.sign(px)
        ny = (qy / len) * Math.sign(py)
      } else if (qx > qy) nx = Math.sign(px)
      else ny = Math.sign(py)

      // Strongest at the edge, sampling inward so the filter never reads past the element.
      const edge = (1 - Math.min(Math.max(-dist / rim, 0), 1)) ** 1.6
      const mx = -(px - Math.min(Math.max(px, -sx), sx)) / (short / 2)
      const my = -(py - Math.min(Math.max(py, -sy), sy)) / (short / 2)
      const dx = Math.min(Math.max(-nx * edge + mx * MAGNIFY, -1), 1)
      const dy = Math.min(Math.max(-ny * edge + my * MAGNIFY, -1), 1)

      const i = (y * w + x) * 4
      img.data[i] = 128 + dx * 127
      img.data[i + 1] = 128 + dy * 127
      img.data[i + 2] = 128
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  return canvas.toDataURL()
}

const CHANNELS = [
  { k: 1, keep: '1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0', out: 'r' },
  { k: 0.97, keep: '0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0', out: 'g' },
  { k: 0.94, keep: '0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0', out: 'b' },
]

type TrackProps = React.ComponentProps<'div'> & {
  /** Index of the selected [data-glass-item] child, or null for none. */
  active: number | null
  /** Refraction strength in px. */
  strength?: number
}

/**
 * A row of tabs or segmented options on liquid glass, with a glass capsule
 * that slides under the selected item and stretches like a droplet on the
 * way. The children keep their own roles and markup; mark each option data-glass-item.
 */
export function GlassTabs({ active, strength = 28, className, children, onPointerMove, ...rest }: TrackProps) {
  const filterId = `lg-${useId().replace(/:/g, '')}`
  const rowRef = useRef<HTMLDivElement>(null)
  const lensRef = useRef<HTMLSpanElement>(null)
  const dropRef = useRef<HTMLSpanElement>(null)
  const prev = useRef<number | null>(null)
  const liquidTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [size, setSize] = useState<{ w: number; h: number; r: number } | null>(null)

  // Placed straight from the DOM, so resizes and late font loads don't re-render.
  const place = useCallback((instant = false) => {
    const row = rowRef.current
    const lens = lensRef.current
    if (!row || !lens) return
    const target = active === null ? null : row.querySelectorAll<HTMLElement>('[data-glass-item]')[active]
    if (!target?.offsetWidth) {
      lens.style.opacity = '0'
      prev.current = null
      return
    }
    const snap = instant || prev.current === null
    if (snap) lens.style.transition = 'none'
    lens.style.width = `${target.offsetWidth}px`
    lens.style.height = `${target.offsetHeight}px`
    lens.style.borderRadius = getComputedStyle(target).borderTopLeftRadius
    // Measured, not offsetLeft/Top, so items may sit inside a list.
    const r = target.getBoundingClientRect()
    const o = row.getBoundingClientRect()
    lens.style.transform = `translate(${r.left - o.left}px, ${r.top - o.top}px)`
    if (snap) {
      void lens.offsetWidth // commit the jump before transitions return
      lens.style.transition = ''
    }
    lens.style.opacity = '1'

    const moved = prev.current !== null && prev.current !== active
    prev.current = active
    if (moved && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      lens.classList.add('is-liquid')
      clearTimeout(liquidTimer.current)
      liquidTimer.current = setTimeout(() => lens.classList.remove('is-liquid'), 520)
      dropRef.current?.animate(
        [
          { transform: 'scale(1, 1)' },
          { transform: 'scale(1.16, 1.06)', offset: 0.3 },
          { transform: 'scale(0.96, 1.03)', offset: 0.65 },
          { transform: 'scale(1, 1)' },
        ],
        { duration: 600, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' },
      )
    }
  }, [active])

  const placeRef = useRef(place)
  useLayoutEffect(() => {
    placeRef.current = place
    place()
  }, [place])

  // One observer for the life of the row: re-place the lens and rebuild the lens map.
  useEffect(() => {
    const row = rowRef.current
    if (!row) return
    const observer = new ResizeObserver(() => {
      placeRef.current(true)
      if (!SUPPORTS_REFRACTION) return
      const w = Math.round(row.offsetWidth)
      const h = Math.round(row.offsetHeight)
      const r = parseFloat(getComputedStyle(row).borderTopLeftRadius) || 0
      setSize((s) => (s && s.w === w && s.h === h && s.r === r ? s : { w, h, r }))
    })
    observer.observe(row)
    document.fonts?.ready.then(() => placeRef.current(true)).catch(() => {})
    return () => {
      observer.disconnect()
      clearTimeout(liquidTimer.current)
    }
  }, [])

  const map = useMemo(() => (size && size.w && size.h ? displacementMap(size.w, size.h, size.r) : null), [size])
  const refract = map
    ? { WebkitBackdropFilter: `url(#${filterId}) blur(2px) saturate(170%) brightness(1.04)`, backdropFilter: `url(#${filterId}) blur(2px) saturate(170%) brightness(1.04)` }
    : undefined

  return (
    <div
      ref={rowRef}
      className={cn('glass relative', map && 'glass--refract', className)}
      style={refract}
      // The rim's bright edge turns to face the pointer.
      onPointerMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const angle = Math.atan2(e.clientX - (rect.left + rect.width / 2), -(e.clientY - (rect.top + rect.height / 2)))
        e.currentTarget.style.setProperty('--light-angle', `${((angle * 180) / Math.PI).toFixed(1)}deg`)
        onPointerMove?.(e)
      }}
      {...rest}
    >
      {map && size && (
        <svg className="pointer-events-none absolute size-0 overflow-hidden" aria-hidden="true" focusable="false">
          <filter id={filterId} x="0" y="0" width={size.w} height={size.h} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
            <feImage href={map} x="0" y="0" width={size.w} height={size.h} preserveAspectRatio="none" result="map" />
            {CHANNELS.flatMap(({ k, keep, out }) => [
              <feDisplacementMap key={`${out}-d`} in="SourceGraphic" in2="map" scale={strength * k} xChannelSelector="R" yChannelSelector="G" result={`${out}-d`} />,
              <feColorMatrix key={`${out}-c`} in={`${out}-d`} type="matrix" values={keep} result={out} />,
            ])}
            <feBlend in="r" in2="g" mode="screen" result="rg" />
            <feBlend in="rg" in2="b" mode="screen" />
          </filter>
        </svg>
      )}
      <span ref={lensRef} className="glass-lens" aria-hidden="true">
        <span ref={dropRef} className="glass-lens-drop" />
      </span>
      {children}
    </div>
  )
}
