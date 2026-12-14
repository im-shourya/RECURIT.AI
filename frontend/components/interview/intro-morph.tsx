'use client'

import { useEffect, useRef } from 'react'

/*
 * The interview's opening: a pill in the middle of the screen ("Starting your
 * interview") folds into a ball, which flies on a curve to where the
 * interviewer's messages appear and settles there as the orb. Played once;
 * `onDone` lets the rest of the room come in after it. Skipped (onDone at
 * once) under reduced motion.
 */

const PILL_W = 300
const PILL_H = 56
const BALL = 56
const ORB = 36

export function IntroMorph({ target, onDone }: { target: React.RefObject<HTMLElement | null>; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const label = useRef<HTMLSpanElement>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])

  useEffect(() => {
    const el = ref.current
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      done.current()
      return
    }
    // Where the ball lands: the interviewer's picture beside its first message.
    const t = target.current?.getBoundingClientRect()
    const cx = window.innerWidth / 2, cy = window.innerHeight * 0.46
    const tx = t ? t.left + ORB / 2 : window.innerWidth * 0.08
    const ty = t ? t.top - ORB / 2 : window.innerHeight * 0.75
    const dx = tx - cx, dy = ty - cy

    // 1) the words leave, 2) the pill folds into a ball, 3) the ball arcs over and lands.
    label.current?.animate(
      [{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(6px)' }],
      { duration: 220, delay: 650, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' },
    )
    const fold = el.animate(
      [
        { width: `${PILL_W}px`, height: `${PILL_H}px` },
        { width: `${BALL}px`, height: `${BALL + 6}px`, offset: 0.8 },
        { width: `${BALL}px`, height: `${BALL}px` },
      ],
      { duration: 520, delay: 760, easing: 'cubic-bezier(.65,0,.35,1)', fill: 'forwards' },
    )
    // A quadratic curve sampled into keyframes: up and over, then down onto the target.
    const steps = 10
    const frames: Keyframe[] = []
    for (let k = 0; k <= steps; k++) {
      const u = k / steps
      const x = 2 * (1 - u) * u * (dx * 0.25) + u * u * dx
      const y = 2 * (1 - u) * u * (dy * 0.2 - 140) + u * u * dy
      const scale = 1 + Math.sin(u * Math.PI) * 0.35 - u * (1 - ORB / BALL)
      frames.push({ transform: `translate(-50%, -50%) translate(${x}px, ${y}px) scale(${scale})` })
    }
    const fly = el.animate(frames, { duration: 820, delay: 1280, easing: 'cubic-bezier(.5,0,.1,1)', fill: 'forwards' })
    const fade = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, delay: 2060, fill: 'forwards' })
    fade.onfinish = () => done.current()
    return () => [fold, fly, fade].forEach((a) => a.cancel())
  }, [target])

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed left-1/2 top-[46%] z-40 flex items-center justify-center overflow-hidden rounded-full border border-border bg-card shadow-elevation-3"
      style={{ width: PILL_W, height: PILL_H, transform: 'translate(-50%, -50%)' }}
    >
      <span ref={label} className="whitespace-nowrap text-sm text-muted-foreground">
        Starting your interview…
      </span>
    </div>
  )
}
