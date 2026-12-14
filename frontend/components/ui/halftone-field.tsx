'use client'

import { useEffect, useRef } from 'react'

import { cn } from '@/lib/utils'

/*
 * A halftone field: a grid of ink dots whose size follows slowly drifting
 * noise, a few of them cobalt, with a soft ripple under the cursor. Crisp
 * dots, no glow. One fragment shader on the GPU, ~30 fps, paused off screen
 * and in background tabs, one still frame under reduced motion, nothing at
 * all without WebGL. Decorative only.
 */

const VERTEX = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`

const FRAGMENT = `
precision mediump float;
uniform vec2 u_res;
uniform float u_time;
uniform vec2 u_mouse;   // device px from the bottom-left; negative when absent
uniform vec3 u_ink;
uniform vec3 u_accent;
uniform float u_cell;   // device px

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int k = 0; k < 4; k++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 id = floor(px / u_cell);
  vec2 c = (id + 0.5) * u_cell;
  float t = u_time * 0.035;

  float field = smoothstep(0.38, 0.78, fbm(c / u_res.y * 2.4 + vec2(t, -t * 0.6)));
  if (u_mouse.x >= 0.0) {
    float d = distance(c, u_mouse) / (u_cell * 7.0);
    field += 0.45 * exp(-d * d) * (0.65 + 0.35 * sin(d * 5.0 - u_time * 2.5));
  }

  float r = clamp(field, 0.0, 1.0) * 0.42 * u_cell;
  float aa = u_cell / 14.0;
  float disc = (1.0 - smoothstep(r - aa, r, length(px - c))) * step(aa, r);
  float isAccent = step(0.84, hash(id + 7.0));
  float alpha = disc * mix(0.2, 0.85, isAccent);
  gl_FragColor = vec4(mix(u_ink, u_accent, isAccent) * alpha, alpha);
}
`

function rgb(value: string, fallback: [number, number, number]): [number, number, number] {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i)?.[1]
  if (!hex) return fallback
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
}

export function HalftoneField({ className, cell = 14 }: { className?: string; cell?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    const gl = canvas?.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false })
    if (!canvas || !gl) return

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const program = gl.createProgram()!
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX))
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT))
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
    gl.useProgram(program)

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(program, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const u = (name: string) => gl.getUniformLocation(program, name)
    const [uRes, uTime, uMouse, uInk, uAccent, uCell] = ['u_res', 'u_time', 'u_mouse', 'u_ink', 'u_accent', 'u_cell'].map(u)

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const start = performance.now()
    const mouse = { x: -1, y: -1 }
    let dpr = 1
    let raf = 0
    let last = 0
    let visible = true

    const readColors = () => {
      const css = getComputedStyle(document.documentElement)
      gl.uniform3fv(uInk, rgb(css.getPropertyValue('--foreground'), [0.96, 0.96, 0.96]))
      gl.uniform3fv(uAccent, rgb(css.getPropertyValue('--primary'), [0.16, 0.41, 0.96]))
    }
    const draw = (now: number) => {
      gl.uniform1f(uTime, reduced ? 0 : (now - start) / 1000)
      gl.uniform2f(uMouse, mouse.x, mouse.y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const loop = (now: number) => {
      raf = 0
      if (!visible || document.hidden) return
      if (now - last > 33) { // ~30 fps is plenty for a slow drift
        last = now
        draw(now)
      }
      raf = requestAnimationFrame(loop)
    }
    const run = () => {
      if (reduced) draw(performance.now())
      else if (!raf && visible && !document.hidden) raf = requestAnimationFrame(loop)
    }
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr))
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr))
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uRes, canvas.width, canvas.height)
      gl.uniform1f(uCell, cell * dpr)
      if (reduced) draw(performance.now())
    }

    readColors()
    resize()
    run()

    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
    const inView = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting
      run()
    })
    inView.observe(canvas)
    // Light and dark themes swap the class on <html>.
    const themeObserver = new MutationObserver(() => {
      readColors()
      if (reduced) draw(performance.now())
    })
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
    const onPointer = (e: PointerEvent) => {
      if (reduced) return
      const rect = canvas.getBoundingClientRect()
      const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom
      mouse.x = inside ? (e.clientX - rect.left) * dpr : -1
      mouse.y = inside ? (rect.bottom - e.clientY) * dpr : -1
    }
    window.addEventListener('pointermove', onPointer, { passive: true })
    document.addEventListener('visibilitychange', run)

    return () => {
      cancelAnimationFrame(raf)
      resizeObserver.disconnect()
      inView.disconnect()
      themeObserver.disconnect()
      window.removeEventListener('pointermove', onPointer)
      document.removeEventListener('visibilitychange', run)
      // Not loseContext(): the canvas keeps its context, and a remount (React dev
      // runs effects twice) would get the dead one back.
      gl.deleteProgram(program)
    }
  }, [cell])

  return <canvas ref={ref} aria-hidden="true" className={cn('pointer-events-none block', className)} />
}
