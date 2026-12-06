'use client'

import { useEffect, useRef, useState } from 'react'

export type OrbState = 'idle' | 'speaking' | 'listening' | 'thinking'

/*
 * The interviewer's presence: a glass sphere with light swirling inside it.
 * One fragment shader draws everything — domain-warped noise twisted around
 * the centre for the swirl, a fake refraction that magnifies towards the
 * rim, a fresnel edge, a specular highlight and a soft halo — so a frame is a
 * single draw call. The voice level brightens the core, speeds the swirl and
 * swells the sphere.
 */

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`

const FRAGMENT = `
precision highp float;
uniform vec2 uRes;
uniform float uTime;
uniform float uLevel;
uniform vec3 uInk;
uniform vec3 uAccent;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = m * p; a *= 0.5; }
  return v;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);
  float R = 0.34 + uLevel * 0.025;
  float r = length(uv);
  vec2 p = uv / R;
  float d = length(p);
  float inside = smoothstep(1.0, 0.98, d);
  float z = sqrt(max(0.0, 1.0 - d * d));

  // Refraction: the glass magnifies the swirl towards its edge.
  vec2 q = p / (0.55 + 0.45 * z);
  float rad = length(q);
  float ang = atan(q.y, q.x) + uTime * 0.6 + (1.0 - rad) * 2.4;
  vec2 sw = vec2(cos(ang), sin(ang)) * rad;

  vec2 warp = vec2(fbm(sw * 1.8 + uTime * 0.3), fbm(sw * 1.8 - uTime * 0.25 + 3.1));
  float n = fbm(sw * 2.2 + warp * 1.7 + vec2(uTime * 0.2, -uTime * 0.15));
  float ribbon = smoothstep(0.52, 0.82, n);
  float core = exp(-rad * rad * 3.2) * (0.45 + uLevel * 0.7);

  float plasma = (ribbon * 0.85 + n * 0.3 + core) * inside;
  float rim = pow(1.0 - z, 3.0) * inside * 0.5;
  float spec = smoothstep(0.32, 0.0, length(p - vec2(-0.38, 0.42))) * 0.22 * inside;
  // Fades to zero well inside the canvas, so its square edge never shows.
  float halo = exp(-max(r - R, 0.0) * 10.0) * (1.0 - inside) * (0.16 + uLevel * 0.4) * smoothstep(0.5, 0.36, r);

  float alpha = clamp(plasma * 0.9 + rim + spec + halo, 0.0, 1.0);
  vec3 color = mix(uInk, uAccent, ribbon * inside * 0.3);
  gl_FragColor = vec4(color * alpha, alpha);
}
`

function rgb(value: string, fallback: [number, number, number]): [number, number, number] {
  const hex = value.trim().replace('#', '')
  if (!/^[0-9a-f]{6}$/i.test(hex)) return fallback
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
}

// How fast the light turns in each state; the voice adds to it while speaking.
const SPEED: Record<OrbState, number> = { idle: 0.2, listening: 0.35, speaking: 0.55, thinking: 1.3 }

/**
 * `getLevel` returns 0..1 (the interviewer's audio while it speaks, the
 * candidate's mic while it listens) and is read every frame, so audio never
 * re-renders React. Without WebGL it falls back to a static CSS sphere.
 */
export function AiOrb({ state, getLevel, className }: { state: OrbState; getLevel: () => number; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const stateRef = useRef(state)
  const [fallback, setFallback] = useState(false)

  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    const canvas = canvasRef.current
    const gl = canvas?.getContext('webgl', { premultipliedAlpha: true, antialias: false })
    if (!canvas || !gl) {
      setFallback(true)
      return
    }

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
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFallback(true)
      return
    }
    gl.useProgram(program)

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const aPos = gl.getAttribLocation(program, 'aPos')
    gl.enableVertexAttribArray(aPos)
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0)

    const u = (name: string) => gl.getUniformLocation(program, name)
    const uRes = u('uRes'), uTime = u('uTime'), uLevel = u('uLevel'), uInk = u('uInk'), uAccent = u('uAccent')

    const readColors = () => {
      const css = getComputedStyle(document.documentElement)
      gl.uniform3fv(uInk, rgb(css.getPropertyValue('--foreground'), [0.96, 0.96, 0.96]))
      gl.uniform3fv(uAccent, rgb(css.getPropertyValue('--primary'), [0.16, 0.41, 0.96]))
    }
    readColors()
    const theme = new MutationObserver(readColors)
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    let last = performance.now()
    let time = 2 // start mid-swirl, so a still frame already looks alive
    let level = 0
    let speed = SPEED[stateRef.current]

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5)
      const w = Math.round(canvas.clientWidth * dpr)
      const h = Math.round(canvas.clientHeight * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        gl.viewport(0, 0, w, h)
      }

      const s = stateRef.current
      const target = s === 'idle' ? 0 : s === 'thinking' ? 0.25 + 0.15 * Math.sin(now / 400) : getLevel()
      // Listening only lets the candidate's voice nudge the orb.
      level += (Math.min(1, Math.max(0, target)) * (s === 'listening' ? 0.35 : 1) - level) * 0.12
      speed += (SPEED[s] + (s === 'speaking' ? level * 1.2 : 0) - speed) * 0.05
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      if (!reduced) time += dt * speed

      gl.uniform2f(uRes, w, h)
      gl.uniform1f(uTime, time)
      gl.uniform1f(uLevel, level)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)

    return () => {
      cancelAnimationFrame(frame)
      theme.disconnect()
    }
  }, [getLevel])

  if (fallback) {
    return (
      <div aria-hidden className={className}>
        <div className="mx-auto aspect-square w-[68%] rounded-full bg-[radial-gradient(circle_at_40%_35%,var(--foreground),color-mix(in_srgb,var(--foreground)_25%,transparent)_55%,transparent_72%)] opacity-80" />
      </div>
    )
  }
  return <canvas ref={canvasRef} aria-hidden className={className} />
}
