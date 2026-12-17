import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { api } from '@/lib/api'

// A short pause ends a chunk, which is transcribed straight away while the candidate carries on.
export const SILENCE_MS = 700
// The answer is sent once nothing has been said for this long and every chunk is written down.
export const FINAL_SILENCE_MS = 1600
// Shorter bursts (a cough, a door) are dropped instead of transcribed.
export const MIN_SPEECH_MS = 450
// Speech is a level well above the room's own noise, which is learnt as the
// interview runs, so a fan or traffic does not count and a quiet voice does.
const SPEECH_OVER_NOISE = 2.5
const MIN_SPEECH_LEVEL = 3
export const MAX_SEGMENT_MS = 120_000

export type SpeechState = { floor: number; lastVoiceAt: number; startedAt: number | null }
export type SpeechDecision = 'start' | 'drop' | 'send' | null

export function audioType() {
  if (typeof MediaRecorder === 'undefined') return null
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  ) ?? null
}

/** How an open segment ends: too little speech is dropped, otherwise sent. */
export function segmentEnd(s: SpeechState): 'drop' | 'send' {
  return s.startedAt === null || s.lastVoiceAt - s.startedAt < MIN_SPEECH_MS ? 'drop' : 'send'
}

/**
 * One mic level reading in, the next state and what to do out. Pure, so the
 * thresholds can be tested without a microphone.
 * listening: the page accepts an answer now. aiSpeaking: the interviewer's voice is playing.
 */
export function speechStep(
  s: SpeechState,
  level: number,
  now: number,
  { listening, aiSpeaking }: { listening: boolean; aiSpeaking: boolean },
): { state: SpeechState; decision: SpeechDecision } {
  let { floor, lastVoiceAt } = s
  const { startedAt } = s
  // Learn the room's background level only while nobody is speaking, and never from spikes.
  if (startedAt === null && !aiSpeaking) {
    floor = floor === 0 ? level : floor * 0.97 + Math.min(level, floor * 1.5 + 1) * 0.03
  }
  if (!listening || aiSpeaking) return { state: { floor, lastVoiceAt, startedAt }, decision: null }
  const threshold = Math.max(floor * SPEECH_OVER_NOISE, floor + 5, MIN_SPEECH_LEVEL)
  if (level >= threshold) {
    lastVoiceAt = now
    if (startedAt === null) return { state: { floor, lastVoiceAt, startedAt: now }, decision: 'start' }
  }
  const state = { floor, lastVoiceAt, startedAt }
  if (startedAt !== null && (now - lastVoiceAt > SILENCE_MS || now - startedAt > MAX_SEGMENT_MS)) {
    return { state, decision: segmentEnd(state) }
  }
  return { state, decision: null }
}

/** A spoken reply to "end the interview now?": yes, no, or unclear (null). */
export function yesOrNo(text: string): 'yes' | 'no' | null {
  const t = ` ${text.toLowerCase().replace(/[^a-z' ]+/g, ' ').replace(/\s+/g, ' ')} `
  // "Yes, one more thing" means more; "no, that's all" means end.
  if (/ (not yet|not done|wait|one more|hold on|something (else )?to add|i have more) /.test(t)) return 'no'
  if (/ (yes|yeah|yep|yup|sure|ok|okay|end it|end the interview|that's all|thats all|done|i'm done|finish) /.test(t)) return 'yes'
  if (/ (no|nope|nah) /.test(t)) return 'no'
  return null
}

type Options = {
  token: string
  stream: RefObject<MediaStream | null>
  speakingRef: RefObject<boolean>
  /** True when the page accepts a spoken answer now. */
  canListen: () => boolean
  /** One chunk of the answer, in order, as soon as it is written down. */
  onText: (text: string) => void
  /** The candidate has finished: every chunk is in and the pause was long enough. */
  onFinal: () => void
  onUnavailable: () => void
}

/**
 * Microphone always on. Speech is cut into chunks at short pauses; each chunk is
 * uploaded and transcribed at once and handed to onText in order. After a longer
 * pause, once every chunk is in, onFinal says the answer is complete.
 * Only the speech itself is uploaded, never silence, to keep voice calls cheap.
 */
export function useVoiceAnswer(options: Options) {
  const opts = useRef(options)
  useEffect(() => {
    opts.current = options
  })
  const [listening, setListening] = useState<'idle' | 'hearing'>('idle')
  const speech = useRef<SpeechState>({ floor: 0, lastVoiceAt: 0, startedAt: null })
  const segment = useRef<{ recorder: MediaRecorder; chunks: Blob[] } | null>(null)
  const inflight = useRef(0) // chunks uploaded but not yet written down
  const order = useRef<Promise<void>>(Promise.resolve()) // keeps chunk text in the order spoken
  const answering = useRef(false) // at least one chunk since the last final
  const forceFinal = useRef(false) // "I'm done": no need to wait for the long pause

  const maybeFinal = useCallback(() => {
    const o = opts.current
    if (!answering.current || inflight.current > 0 || segment.current || !o.canListen()) return
    if (!forceFinal.current && Date.now() - speech.current.lastVoiceAt < FINAL_SILENCE_MS) return
    answering.current = forceFinal.current = false
    o.onFinal()
  }, [])

  const finishSegment = useCallback(() => {
    const seg = segment.current
    const end = segmentEnd(speech.current)
    segment.current = null
    speech.current = { ...speech.current, startedAt: null }
    if (!seg || seg.recorder.state !== 'recording') return
    if (end === 'drop') {
      seg.recorder.onstop = null
      seg.recorder.stop()
      setListening('idle')
      return
    }
    seg.recorder.onstop = () => {
      const blob = new Blob(seg.chunks, { type: seg.recorder.mimeType })
      const upload = api.transcribeAnswer(opts.current.token, blob) // starts now, in parallel
      inflight.current += 1
      answering.current = true
      order.current = order.current.then(async () => {
        try {
          const { text } = await upload
          if (text) opts.current.onText(text)
        } catch {
          opts.current.onUnavailable()
        } finally {
          inflight.current -= 1
          maybeFinal()
        }
      })
    }
    setListening('idle')
    seg.recorder.stop()
  }, [maybeFinal])

  /** Called with every mic level reading (0-100). */
  const onLevel = useCallback(
    (level: number) => {
      const o = opts.current
      const { state, decision } = speechStep(speech.current, level, Date.now(), {
        listening: o.canListen(),
        aiSpeaking: o.speakingRef.current,
      })
      speech.current = state
      if (decision === 'start') {
        const type = audioType()
        const audio = o.stream.current?.getAudioTracks()
        if (!type || !audio?.length) {
          speech.current = { ...state, startedAt: null }
          return
        }
        const recorder = new MediaRecorder(new MediaStream(audio), { mimeType: type })
        const seg = { recorder, chunks: [] as Blob[] }
        recorder.ondataavailable = (e) => e.data.size > 0 && seg.chunks.push(e.data)
        recorder.start(500)
        segment.current = seg
        setListening('hearing')
      } else if (decision) {
        finishSegment()
      }
      maybeFinal()
    },
    [finishSegment, maybeFinal],
  )

  /** "I'm done": end the chunk now and send as soon as it is written down. */
  const finishAnswer = useCallback(() => {
    forceFinal.current = true
    if (segment.current) finishSegment()
    else maybeFinal()
  }, [finishSegment, maybeFinal])

  /** Stop recording without sending anything. */
  const stopSegment = useCallback(() => {
    answering.current = forceFinal.current = false
    if (segment.current?.recorder.state === 'recording') segment.current.recorder.stop()
    segment.current = null
    speech.current = { ...speech.current, startedAt: null }
    setListening('idle')
  }, [])

  // After the interviewer speaks, silence is counted afresh.
  const resetSilence = useCallback(() => {
    speech.current = { ...speech.current, lastVoiceAt: 0 }
  }, [])

  useEffect(() => stopSegment, [stopSegment])

  return { listening, onLevel, finishSegment: finishAnswer, stopSegment, resetSilence }
}
