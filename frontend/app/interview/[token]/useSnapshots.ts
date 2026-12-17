import { useEffect, type RefObject } from 'react'
import { api } from '@/lib/api'

// One at a random moment in every 20-40 seconds, camera and screen independently.
const SNAPSHOT_MIN_MS = 20_000
const SNAPSHOT_MAX_MS = 40_000
const SNAPSHOT_WIDTH = 960
// Live camera check: faces and phones every few seconds; the server keeps only problem frames.
const CHECK_EVERY_MS = 4_000
const CHECK_BACKOFF_MS = 30_000
const CHECK_WIDTH = 640

/** One JPEG frame from a playing video, scaled down; null if not ready. */
function grabFrame(video: HTMLVideoElement | null, width = SNAPSHOT_WIDTH): Promise<Blob | null> {
  if (!video || !video.videoWidth) return Promise.resolve(null)
  const scale = Math.min(1, width / video.videoWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7))
}

/** Snapshots at random moments while active, camera and screen on separate clocks. */
export function useSnapshots(
  token: string,
  active: boolean,
  camera: RefObject<HTMLVideoElement | null>,
  screen: RefObject<HTMLVideoElement | null>,
) {
  /** An extra camera and screen pair right now, for when something was just flagged. */
  const snapNow = () => {
    for (const [kind, video] of [['camera', camera.current], ['screen', screen.current]] as const) {
      grabFrame(video).then((frame) => frame && api.uploadInterviewSnapshot(token, frame, kind).catch(() => undefined))
    }
  }

  // Live camera check. One request at a time; slows down while the check is unavailable.
  useEffect(() => {
    if (!active) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      let delay = CHECK_EVERY_MS
      const frame = await grabFrame(camera.current, CHECK_WIDTH)
      if (frame) await api.checkInterviewFrame(token, frame).catch(() => { delay = CHECK_BACKOFF_MS })
      if (!stopped) timer = setTimeout(tick, delay)
    }
    timer = setTimeout(tick, CHECK_EVERY_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [active, token, camera])

  useEffect(() => {
    if (!active) return
    const timers: ReturnType<typeof setTimeout>[] = []
    const schedule = (kind: 'camera' | 'screen') => {
      const delay = SNAPSHOT_MIN_MS + Math.random() * (SNAPSHOT_MAX_MS - SNAPSHOT_MIN_MS)
      timers.push(
        setTimeout(async () => {
          const frame = await grabFrame(kind === 'camera' ? camera.current : screen.current)
          if (frame) api.uploadInterviewSnapshot(token, frame, kind).catch(() => undefined)
          schedule(kind)
        }, delay),
      )
    }
    schedule('camera')
    schedule('screen')
    return () => timers.forEach(clearTimeout)
  }, [active, token, camera, screen])

  return snapNow
}
