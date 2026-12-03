'use client'

import { useState, useEffect, useRef, useCallback, use } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  AlertCircle,
  CheckCircle,
  Circle,
  Clock,
  Monitor,
  MonitorUp,
  Send,
  ShieldCheck,
  Video,
  Volume2,
  XCircle,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { api } from '@/lib/api'
import { AiOrb, type OrbState } from '@/components/interview/ai-orb'

const ROUNDS: Record<string, { name: string; badge: string }> = {
  intro: { name: 'Introduction', badge: 'bg-primary/10 text-primary border-primary/20' },
  project: { name: 'Project', badge: 'bg-indigo/10 text-indigo border-indigo/20' },
  domain: { name: 'Domain knowledge', badge: 'bg-cyan/10 text-cyan border-cyan/20' },
}

// A spoken answer is sent after this much silence.
const SILENCE_MS = 4000
// Shorter bursts (a cough, a door) are dropped instead of transcribed.
const MIN_SPEECH_MS = 1000
// Speech is a level well above the room's own noise, which is learnt as the
// interview runs, so a fan or traffic does not count and a quiet voice does.
const SPEECH_OVER_NOISE = 2.5
const MIN_SPEECH_LEVEL = 3
const MAX_SEGMENT_MS = 120_000
// Snapshots: one at a random moment in every 20-40 seconds, camera and screen independently.
const SNAPSHOT_MIN_MS = 20_000
const SNAPSHOT_MAX_MS = 40_000
const SNAPSHOT_WIDTH = 960

type Stage =
  | 'checking' | 'unavailable' | 'briefing' | 'devices'
  | 'interview' | 'processing' | 'complete' | 'failed'
type Message = { role: 'ai' | 'user'; text: string }

function audioType() {
  if (typeof MediaRecorder === 'undefined') return null
  return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) =>
    MediaRecorder.isTypeSupported(t),
  ) ?? null
}

/** One JPEG frame from a playing video, scaled down; null if not ready. */
function grabFrame(video: HTMLVideoElement | null): Promise<Blob | null> {
  if (!video || !video.videoWidth) return Promise.resolve(null)
  const scale = Math.min(1, SNAPSHOT_WIDTH / video.videoWidth)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7))
}

/** Chromium only; null means the browser cannot tell. */
function hasExtraScreen(): boolean | null {
  const s = window.screen as Screen & { isExtended?: boolean }
  return typeof s.isExtended === 'boolean' ? s.isExtended : null
}

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`

function CheckRow({ ok, label, hint }: { ok: boolean | null; label: string; hint?: string }) {
  return (
    <li className="flex items-start gap-3 py-2">
      {ok === true ? (
        <CheckCircle className="h-5 w-5 text-cyan shrink-0" aria-hidden />
      ) : ok === false ? (
        <XCircle className="h-5 w-5 text-rose shrink-0" aria-hidden />
      ) : (
        <Circle className="h-5 w-5 text-muted-foreground shrink-0" aria-hidden />
      )}
      <div>
        <p className="text-sm font-medium">
          {label}
          <span className="sr-only">: {ok === true ? 'passed' : ok === false ? 'failed' : 'pending'}</span>
        </p>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
    </li>
  )
}

export default function InterviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)
  const [stage, setStage] = useState<Stage>('checking')
  const [linkError, setLinkError] = useState('')
  const [totalTime, setTotalTime] = useState(30 * 60)
  const [timeRemaining, setTimeRemaining] = useState(30 * 60)
  const [driveName, setDriveName] = useState('')

  // Briefing
  const [consent, setConsent] = useState({ media: false, screen: false, ai: false })

  // Device checks
  const [camOk, setCamOk] = useState<boolean | null>(null)
  const [screenOk, setScreenOk] = useState<boolean | null>(null)
  const [singleScreen, setSingleScreen] = useState<boolean | null>(null)
  // Only shown after the link check, so the server render never reads it.
  const [voiceSupported] = useState(() => audioType() !== null)
  const [voiceOff, setVoiceOff] = useState(false)

  // Interview
  const [messages, setMessages] = useState<Message[]>([])
  const [round, setRound] = useState('intro')
  const [questionNo, setQuestionNo] = useState(1)
  const [totalQuestions, setTotalQuestions] = useState(0)
  const [draft, setDraft] = useState('')
  const [listening, setListening] = useState<'idle' | 'hearing' | 'transcribing'>('idle')
  const [aiSpeaking, setAiSpeaking] = useState(false)
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [blocked, setBlocked] = useState('') // why the interview is paused
  const [endError, setEndError] = useState('')

  const videoRef = useRef<HTMLVideoElement>(null)
  const meterRef = useRef<HTMLDivElement>(null)
  // Levels the orb reads every frame: the candidate's mic, and the interviewer's voice.
  const micLevel = useRef(0)
  const chatEnd = useRef<HTMLLIElement>(null)
  const aiAudio = useRef<{ ctx: AudioContext; analyser: AnalyserNode; data: Uint8Array; wired: WeakSet<HTMLAudioElement> } | null>(null)
  const camStream = useRef<MediaStream | null>(null)
  const screenStream = useRef<MediaStream | null>(null)
  const screenVideo = useRef<HTMLVideoElement | null>(null)
  const questionAudio = useRef<HTMLAudioElement | null>(null)
  // One spoken-answer segment: recorder, chunks, when speech was last heard.
  const segment = useRef<{ recorder: MediaRecorder; chunks: Blob[]; startedAt: number } | null>(null)
  const lastVoiceAt = useRef(0)
  const noiseFloor = useRef(0)
  const transcribingRef = useRef(false)
  const onLevel = useRef<(level: number) => void>(() => undefined)
  const speakingRef = useRef(false)
  const sendingRef = useRef(false)
  const stageRef = useRef<Stage>('checking')
  const endingRef = useRef(false)
  const draftRef = useRef('')
  const timeRemainingRef = useRef(30 * 60)
  useEffect(() => {
    stageRef.current = stage
    draftRef.current = draft
  }, [stage, draft])

  const flag = useCallback(
    (type: string, detail = '') => {
      if (stageRef.current === 'interview') api.reportInterviewEvent(token, type, detail)
    },
    [token],
  )

  // ── Link check before asking for any device ──
  useEffect(() => {
    let active = true
    api
      .getInterviewConfig(token)
      .then((cfg) => {
        if (!active) return
        setTotalTime(cfg.max_duration_seconds)
        setTimeRemaining(cfg.max_duration_seconds)
        timeRemainingRef.current = cfg.max_duration_seconds
        setDriveName(cfg.drive_name)
        setStage('briefing')
      })
      .catch((err) => {
        if (!active) return
        setLinkError(err instanceof Error ? err.message : '')
        setStage('unavailable')
      })
    return () => {
      active = false
    }
  }, [token])

  // ── Release everything on unmount ──
  useEffect(() => {
    return () => {
      questionAudio.current?.pause()
      if (questionAudio.current?.src.startsWith('blob:')) URL.revokeObjectURL(questionAudio.current.src)
      aiAudio.current?.ctx.close().catch(() => undefined)
      if (segment.current?.recorder.state === 'recording') segment.current.recorder.stop()
      camStream.current?.getTracks().forEach((t) => t.stop())
      screenStream.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // ── Camera, microphone and level meter ──
  const startCamera = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
      camStream.current = stream
      if (videoRef.current) videoRef.current.srcObject = stream
      stream.getTracks().forEach((track) => {
        const kind = track.kind === 'video' ? 'camera_off' : 'mic_off'
        track.onended = () => {
          flag(kind)
          setBlocked(track.kind === 'video' ? 'Your camera turned off.' : 'Your microphone turned off.')
        }
      })
      // Mic level, drawn straight to the DOM so it does not re-render the page.
      const ctx = new AudioContext()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.fftSize)
      const draw = () => {
        if (!camStream.current) return
        // Loudness (RMS of the waveform), which tracks a voice far better than
        // an average over every frequency band did.
        analyser.getByteTimeDomainData(data)
        let sum = 0
        for (const v of data) sum += (v - 128) * (v - 128)
        const level = Math.min(100, (Math.sqrt(sum / data.length) / 128) * 300)
        if (meterRef.current) {
          meterRef.current.style.width = `${level}%`
          meterRef.current.parentElement?.setAttribute('aria-valuenow', String(Math.round(level)))
        }
        micLevel.current = level
        onLevel.current(level)
        requestAnimationFrame(draw)
      }
      draw()
      setCamOk(true)
    } catch {
      setCamOk(false)
    }
  }, [flag])

  const openDeviceCheck = () => {
    setStage('devices')
    const extra = hasExtraScreen()
    setSingleScreen(extra === null ? null : !extra)
    startCamera()
  }

  // Keep the self-view attached when the layout swaps the <video> element.
  useEffect(() => {
    if (videoRef.current && camStream.current) videoRef.current.srcObject = camStream.current
  }, [stage])

  // ── Screen share: the whole screen, nothing narrower ──
  const shareScreen = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'monitor' } as MediaTrackConstraints,
        audio: false,
      })
      const track = stream.getVideoTracks()[0]
      if (track.getSettings().displaySurface !== 'monitor') {
        stream.getTracks().forEach((t) => t.stop())
        toast.error('Please share your entire screen, not a window or tab.')
        setScreenOk(false)
        return false
      }
      screenStream.current = stream
      // Off-screen player, only so frames can be drawn for screenshots.
      const player = document.createElement('video')
      player.muted = true
      player.srcObject = stream
      player.play().catch(() => undefined)
      screenVideo.current = player
      track.onended = () => {
        flag('screen_share_stopped')
        setScreenOk(false)
        setBlocked('Screen sharing stopped.')
      }
      setScreenOk(true)
      return true
    } catch {
      setScreenOk(false)
      return false
    }
  }, [flag])

  // ── Integrity signals while the interview runs. Flags for a person to review. ──
  useEffect(() => {
    if (stage !== 'interview') return
    const onVisibility = () => document.hidden && flag('tab_hidden')
    const onBlur = () => flag('window_blur')
    const onFullscreen = () => {
      if (!document.fullscreenElement) {
        flag('fullscreen_exit')
        setBlocked('You left full screen.')
      }
    }
    const onScreenChange = () => {
      if (hasExtraScreen()) {
        flag('multiple_screens')
        setBlocked('A second screen was connected.')
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    document.addEventListener('fullscreenchange', onFullscreen)
    // Screen fires "change" in Chromium; the DOM types do not declare it.
    const screenEvents = window.screen as unknown as EventTarget
    screenEvents.addEventListener?.('change', onScreenChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('fullscreenchange', onFullscreen)
      screenEvents.removeEventListener?.('change', onScreenChange)
    }
  }, [stage, flag])


  // ── The AI speaks with the server's voice; the mic ignores sound while it plays ──
  const playAudio = useCallback((audio: HTMLAudioElement | null) => {
    const old = questionAudio.current
    old?.pause()
    if (old && old !== audio && old.src.startsWith('blob:')) URL.revokeObjectURL(old.src)
    if (!audio) return
    questionAudio.current = audio
    // Route the voice through an analyser so the orb can move with it. An
    // element can only be wired once, so replays reuse the same connection.
    try {
      if (!aiAudio.current) {
        const ctx = new AudioContext()
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 256
        analyser.connect(ctx.destination)
        aiAudio.current = { ctx, analyser, data: new Uint8Array(analyser.fftSize), wired: new WeakSet() }
      }
      const a = aiAudio.current
      if (!a.wired.has(audio)) {
        a.ctx.createMediaElementSource(audio).connect(a.analyser)
        a.wired.add(audio)
      }
      a.ctx.resume().catch(() => undefined)
    } catch {
      /* the voice still plays; the orb just will not follow it */
    }
    speakingRef.current = true
    setAiSpeaking(true)
    const done = () => {
      speakingRef.current = false
      setAiSpeaking(false)
      lastVoiceAt.current = 0
    }
    audio.onended = done
    audio.onerror = done
    audio.currentTime = 0
    audio.play().catch(done)
  }, [])

  const say = useCallback(
    async (text: string) => {
      // The server speaks whichever question is current, so the text cannot drift.
      // The text appears when the voice starts, not seconds before it.
      const blob = await api.getQuestionAudio(token).catch(() => null)
      setMessages((m) => [...m, { role: 'ai', text }])
      playAudio(blob ? new Audio(URL.createObjectURL(blob)) : null)
    },
    [token, playAudio],
  )

  // 0..1 for the orb: the interviewer's voice while it speaks, otherwise the mic.
  const orbLevel = useCallback(() => {
    const a = aiAudio.current
    if (speakingRef.current && a) {
      a.analyser.getByteTimeDomainData(a.data as Uint8Array<ArrayBuffer>)
      let sum = 0
      for (const v of a.data) sum += (v - 128) * (v - 128)
      return Math.min(1, (Math.sqrt(sum / a.data.length) / 128) * 4)
    }
    return Math.min(1, micLevel.current / 40)
  }, [])

  // Replays the cached clip: no second voice call.
  const replay = () => playAudio(questionAudio.current)

  // ── End ──
  const endInterview = useCallback(async () => {
    if (endingRef.current) return
    endingRef.current = true
    setStage('processing')
    setEndError('')
    questionAudio.current?.pause()
    if (questionAudio.current?.src.startsWith('blob:')) URL.revokeObjectURL(questionAudio.current.src)
    if (segment.current?.recorder.state === 'recording') segment.current.recorder.stop()
    segment.current = null
    camStream.current?.getTracks().forEach((t) => (t.onended = null))
    screenStream.current?.getTracks().forEach((t) => (t.onended = null))
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined)

    try {
      await api.endInterview(token)
    } catch (err) {
      const message = err instanceof Error ? err.message : ''
      // A retry after a lost response: the interview was saved.
      if (!/already ended/i.test(message)) {
        setEndError(message || 'We could not save your interview.')
        setStage('failed')
        endingRef.current = false
        return
      }
    }

    camStream.current?.getTracks().forEach((t) => t.stop())
    screenStream.current?.getTracks().forEach((t) => t.stop())
    camStream.current = null
    setStage('complete')
  }, [token])

  // Keep the newest message in view.
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages.length, listening])

  // ── Timer: counts from a fixed deadline and ends the interview at zero ──
  useEffect(() => {
    if (stage !== 'interview') return
    const deadline = Date.now() + timeRemainingRef.current * 1000
    const interval = setInterval(() => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000))
      setTimeRemaining(left)
      if (left === 0) endInterview()
    }, 1000)
    return () => clearInterval(interval)
  }, [stage, endInterview])

  // ── Send one answer. Only the final text goes to the server. ──
  const submit = useCallback(async () => {
    const answer = draftRef.current.trim()
    if (!answer || sendingRef.current || speakingRef.current) return
    sendingRef.current = true
    setSending(true)
    setMessages((m) => [...m, { role: 'user', text: answer }])
    setDraft('')
    draftRef.current = ''
    try {
      const res = await api.submitAnswer(token, { question_text: '', answer_text: answer, round_name: '' })
      if (res.is_last) {
        await say(res.next_question || 'Thank you. That concludes your interview.')
        setTimeout(endInterview, 4000)
      } else {
        setRound(res.round_name)
        setQuestionNo((n) => n + 1)
        await say(res.next_question)
      }
    } catch (err) {
      setDraft(answer)
      setMessages((m) => m.slice(0, -1))
      toast.error(err instanceof Error ? err.message : 'Your answer was not sent. Please try again.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }, [token, say, endInterview])

  // ── Microphone always on: each spoken answer is recorded, transcribed, sent ──
  // Only the speech itself is uploaded, never silence, to keep voice calls cheap.
  const finishSegment = useCallback(() => {
    const seg = segment.current
    segment.current = null
    if (!seg || seg.recorder.state !== 'recording') return
    if (lastVoiceAt.current - seg.startedAt < MIN_SPEECH_MS) {
      seg.recorder.onstop = null
      seg.recorder.stop()
      setListening('idle')
      return
    }
    seg.recorder.onstop = async () => {
      const blob = new Blob(seg.chunks, { type: seg.recorder.mimeType })
      setListening('transcribing')
      transcribingRef.current = true
      try {
        const { text } = await api.transcribeAnswer(token, blob)
        if (text) {
          draftRef.current = `${draftRef.current} ${text}`.trim()
          setDraft(draftRef.current)
          submit()
        }
      } catch {
        setVoiceOff(true)
        toast.error('Voice transcription is unavailable. Please type your answer.')
      } finally {
        transcribingRef.current = false
        setListening('idle')
      }
    }
    seg.recorder.stop()
  }, [token, submit])

  useEffect(() => {
    onLevel.current = (level) => {
      // Learn the room's background level from the device check onwards, only
      // while nobody is speaking, and never from spikes.
      if (!segment.current && !speakingRef.current) {
        const floor = noiseFloor.current
        noiseFloor.current = floor === 0 ? level : floor * 0.97 + Math.min(level, floor * 1.5 + 1) * 0.03
      }
      if (stageRef.current !== 'interview' || voiceOff || speakingRef.current || sendingRef.current || transcribingRef.current) return
      const now = Date.now()
      const threshold = Math.max(noiseFloor.current * SPEECH_OVER_NOISE, noiseFloor.current + 5, MIN_SPEECH_LEVEL)
      if (level >= threshold) {
        lastVoiceAt.current = now
        if (!segment.current) {
          const type = audioType()
          const audio = camStream.current?.getAudioTracks()
          if (!type || !audio?.length) return
          const recorder = new MediaRecorder(new MediaStream(audio), { mimeType: type })
          const seg = { recorder, chunks: [] as Blob[], startedAt: now }
          recorder.ondataavailable = (e) => e.data.size > 0 && seg.chunks.push(e.data)
          recorder.start(500)
          segment.current = seg
          setListening('hearing')
        }
      }
      const seg = segment.current
      if (seg && (now - lastVoiceAt.current > SILENCE_MS || now - seg.startedAt > MAX_SEGMENT_MS)) {
        finishSegment()
      }
    }
  }, [voiceOff, finishSegment])

  // ── Snapshots at random moments, camera and screen on separate clocks ──
  useEffect(() => {
    if (stage !== 'interview') return
    const timers: ReturnType<typeof setTimeout>[] = []
    const schedule = (kind: 'camera' | 'screen') => {
      const delay = SNAPSHOT_MIN_MS + Math.random() * (SNAPSHOT_MAX_MS - SNAPSHOT_MIN_MS)
      timers.push(
        setTimeout(async () => {
          const frame = await grabFrame(kind === 'camera' ? videoRef.current : screenVideo.current)
          if (frame) api.uploadInterviewSnapshot(token, frame, kind).catch(() => undefined)
          schedule(kind)
        }, delay),
      )
    }
    schedule('camera')
    schedule('screen')
    return () => timers.forEach(clearTimeout)
  }, [stage, token])

  // ── Start ──
  const startInterview = async () => {
    if (!camStream.current || !screenStream.current || starting) return
    setStarting(true)
    try {
      await document.documentElement.requestFullscreen()
    } catch {
      toast.error('Full screen is required. Please allow it and try again.')
      setStarting(false)
      return
    }
    try {
      const res = await api.startInterview(token)
      setTotalQuestions(res.total_questions)
      setRound(res.round_name || 'intro')
      setStage('interview')
      setMessages([
        { role: 'ai', text: `Hello, welcome to your interview${driveName ? ` for ${driveName}` : ''}.` },
      ])
      say(res.first_question || 'Please tell me about yourself.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start the interview.')
      setStarting(false)
    }
  }

  const resume = async () => {
    if (screenOk === false && !(await shareScreen())) return
    if (hasExtraScreen()) {
      toast.error('Disconnect the extra screen first.')
      return
    }
    if (!document.fullscreenElement) {
      try {
        await document.documentElement.requestFullscreen()
      } catch {
        return
      }
    }
    setBlocked('')
  }

  // ─────────────────────── Screens ───────────────────────
  const shell = (children: React.ReactNode) => (
    <div id="main-content" className="min-h-screen bg-background flex items-center justify-center p-4">
      {children}
    </div>
  )

  if (stage === 'checking') return shell(<Spinner className="h-8 w-8 text-primary" />)

  if (stage === 'unavailable')
    return shell(
      <Card className="w-full max-w-md border-border/50">
        <CardContent className="p-8 text-center">
          <AlertCircle className="h-10 w-10 text-rose mx-auto mb-4" aria-hidden />
          <h1 className="text-xl font-bold mb-2">This interview link cannot be used</h1>
          <p className="text-muted-foreground text-sm">
            {(linkError || 'The link is invalid').replace(/\.?$/, '.')} If you think this is a mistake,
            reply to the email that sent you the link.
          </p>
        </CardContent>
      </Card>,
    )

  if (stage === 'briefing') {
    const allConsented = consent.media && consent.screen && consent.ai
    const minutes = Math.round(totalTime / 60)
    const how: Array<[React.ReactNode, string]> = [
      [<Volume2 key="i" className="h-4 w-4" aria-hidden />, 'About ten questions on you, your project and the role, read aloud and shown on screen.'],
      [<Send key="i" className="h-4 w-4" aria-hidden />, `Answer by speaking; a ${SILENCE_MS / 1000}-second pause sends it. Or type and press Ctrl+Enter.`],
      [<Clock key="i" className="h-4 w-4" aria-hidden />, `Up to ${minutes} minutes. Take your time; you can replay any question.`],
    ]
    const rules: Array<[React.ReactNode, string]> = [
      [<Video key="i" className="h-4 w-4" aria-hidden />, 'Camera and microphone stay on. Random photos, no continuous video.'],
      [<MonitorUp key="i" className="h-4 w-4" aria-hidden />, 'Share your entire screen. Random screenshots are taken.'],
      [<Monitor key="i" className="h-4 w-4" aria-hidden />, 'One screen, full screen. Leaving the tab is logged for a person to review.'],
      [<ShieldCheck key="i" className="h-4 w-4" aria-hidden />, 'Phones and other apps away. Nothing is rejected automatically.'],
    ]
    const row = ([icon, text]: [React.ReactNode, string], k: number) => (
      <li key={k} className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</span>
        <span className="text-sm leading-snug">{text}</span>
      </li>
    )
    return shell(
      <div className="w-full max-w-5xl">
        <div className="mb-6">
          <h1 className="text-2xl font-bold tracking-tight">Before you begin{driveName ? `: ${driveName}` : ''}</h1>
          <p className="text-muted-foreground text-sm mt-1">A one-minute read. Then a quick device check.</p>
        </div>
        <div className="grid gap-4 md:grid-cols-[1.1fr_1fr] md:items-start">
          <Card className="border-border/50">
            <CardContent className="space-y-4">
              <section aria-labelledby="how">
                <h2 id="how" className="text-sm font-semibold mb-3">How it works</h2>
                <ul className="space-y-3">{how.map(row)}</ul>
              </section>
              <section aria-labelledby="rules">
                <h2 id="rules" className="text-sm font-semibold mb-3">Interview conditions</h2>
                <ul className="space-y-3">{rules.map(row)}</ul>
              </section>
            </CardContent>
          </Card>

          <Card className="border-border/50">
            <CardContent className="space-y-4">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary" aria-hidden /> Your data and consent
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                AI scores your answers as advice; a person makes every decision. We never detect emotions or lies or
                identify faces or voices: we only count faces in view. Your voice is turned into text and not kept.
                Photos and screenshots are seen only by the hiring team and deleted 60 days after the interview. Reply
                to your invitation email to ask for access, deletion, or another way to interview without a camera;
                asking never counts against you.
              </p>
              <div className="space-y-3">
                {(
                  [
                    ['media', 'Random camera photos, with the number of faces counted.'],
                    ['screen', 'Sharing my entire screen, with random screenshots.'],
                    ['ai', 'Transcribing my spoken answers and AI scoring them as advice.'],
                  ] as const
                ).map(([key, text]) => (
                  <div key={key} className="flex items-start gap-3">
                    <Checkbox
                      id={`consent-${key}`}
                      checked={consent[key]}
                      onCheckedChange={(v) => setConsent((c) => ({ ...c, [key]: v === true }))}
                      className="mt-0.5"
                    />
                    <Label htmlFor={`consent-${key}`} className="text-sm font-normal leading-snug">
                      I agree to: {text}
                    </Label>
                  </div>
                ))}
              </div>
              <Button className="w-full" size="lg" disabled={!allConsented} onClick={openDeviceCheck}>
                Continue to device check
              </Button>
              {!allConsented && <p className="text-center text-xs text-muted-foreground">Tick all three to continue.</p>}
            </CardContent>
          </Card>
        </div>
      </div>,
    )
  }

  if (stage === 'devices') {
    const ready = camOk === true && screenOk === true && singleScreen !== false
    return shell(
      <Card className="w-full max-w-3xl border-border/50">
        <CardContent className="p-8 grid gap-8 md:grid-cols-2">
          <div className="space-y-3">
            <div className="aspect-video rounded-lg bg-muted overflow-hidden">
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover -scale-x-100" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground mb-1">Microphone level: say something</p>
              <div
                role="meter"
                aria-label="Microphone level"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={0}
                className="h-2 rounded-full bg-muted overflow-hidden"
              >
                <div ref={meterRef} className="h-full bg-cyan transition-[width] duration-75" style={{ width: 0 }} />
              </div>
            </div>
          </div>
          <div className="space-y-4">
            <h1 className="text-xl font-bold">Device check</h1>
            <ul aria-live="polite">
              <CheckRow
                ok={camOk}
                label="Camera and microphone"
                hint={camOk === false ? 'Allow camera and microphone in the address bar, then press Retry.' : undefined}
              />
              <CheckRow
                ok={singleScreen}
                label="One screen connected"
                hint={
                  singleScreen === false
                    ? 'Disconnect the extra screen, then press Recheck.'
                    : singleScreen === null
                      ? 'Your browser cannot check this. Use one screen only.'
                      : undefined
                }
              />
              <CheckRow
                ok={screenOk}
                label="Entire screen shared"
                hint={screenOk === false ? 'Choose "Entire screen" in the share dialog.' : undefined}
              />
              <CheckRow
                ok={voiceSupported}
                label="Voice answers"
                hint={voiceSupported ? undefined : 'Not supported in this browser: you will type answers. Chrome or Edge support voice.'}
              />
            </ul>
            <div className="flex flex-wrap gap-2">
              {camOk === false && (
                <Button variant="outline" onClick={startCamera}>
                  <Video className="h-4 w-4 mr-2" aria-hidden /> Retry camera
                </Button>
              )}
              {singleScreen === false && (
                <Button variant="outline" onClick={() => setSingleScreen(!hasExtraScreen())}>
                  <Monitor className="h-4 w-4 mr-2" aria-hidden /> Recheck screens
                </Button>
              )}
              {screenOk !== true && (
                <Button variant="outline" onClick={shareScreen}>
                  <MonitorUp className="h-4 w-4 mr-2" aria-hidden /> Share entire screen
                </Button>
              )}
            </div>
            <Button className="w-full" size="lg" disabled={!ready || starting} onClick={startInterview}>
              {starting ? 'Preparing your questions…' : 'Start interview'}
            </Button>
          </div>
        </CardContent>
      </Card>,
    )
  }

  if (stage === 'processing')
    return shell(
      <div className="text-center space-y-3" role="status">
        <Spinner className="h-8 w-8 text-primary mx-auto" />
        <p className="text-sm text-muted-foreground">Saving your interview. Please keep this page open.</p>
      </div>,
    )

  if (stage === 'failed')
    return shell(
      <Card className="w-full max-w-md border-border/50">
        <CardContent className="p-8 text-center">
          <AlertCircle className="h-10 w-10 text-rose mx-auto mb-4" aria-hidden />
          <h1 className="text-xl font-bold mb-2">Your interview has not been saved yet</h1>
          <p className="text-muted-foreground text-sm mb-6">
            {endError} Your answers are stored as you give them. Check your connection and try again; please do not
            close this page.
          </p>
          <Button onClick={endInterview}>Try again</Button>
        </CardContent>
      </Card>,
    )

  if (stage === 'complete')
    return shell(
      <Card className="w-full max-w-lg border-border/50">
        <CardContent className="p-8 text-center space-y-3">
          <CheckCircle className="h-12 w-12 text-cyan mx-auto" aria-hidden />
          <h1 className="text-2xl font-bold">Interview complete</h1>
          <p className="text-muted-foreground text-sm">
            You answered {messages.filter((m) => m.role === 'user').length} questions in{' '}
            {formatTime(totalTime - timeRemaining)}. The hiring team will review your interview and contact you by
            email.
          </p>
          <p className="text-xs text-muted-foreground">You can close this page now.</p>
        </CardContent>
      </Card>,
    )

  // ── Interview room ──
  const orbState: OrbState = aiSpeaking
    ? 'speaking'
    : sending || listening === 'transcribing'
      ? 'thinking'
      : voiceSupported && !voiceOff
        ? 'listening'
        : 'idle'
  const roundInfo = ROUNDS[round] ?? ROUNDS.intro
  return (
    <div id="main-content" className="min-h-screen lg:h-screen bg-background flex flex-col">
      <header className="border-b border-border/60 px-4 py-3 flex items-center gap-3">
        <Badge variant="secondary" className={roundInfo.badge}>{roundInfo.name}</Badge>
        <span className="text-sm text-muted-foreground whitespace-nowrap">
          <span className="hidden sm:inline">Question </span>
          {Math.min(questionNo, totalQuestions || questionNo)}
          {totalQuestions ? ` of ${totalQuestions}` : ''}
        </span>
        <span className="ml-auto flex items-center gap-2 text-sm font-mono" aria-label={`Time remaining ${formatTime(timeRemaining)}`}>
          <Clock className="h-4 w-4" aria-hidden /> {formatTime(timeRemaining)}
        </span>
        <Button variant="outline" size="sm" className="shrink-0" onClick={() => confirm('End the interview now?') && endInterview()}>
          End interview
        </Button>
      </header>
      <div className="h-1 bg-muted" aria-hidden>
        <div className="h-full bg-primary transition-[width]" style={{ width: `${((totalTime - timeRemaining) / totalTime) * 100}%` }} />
      </div>
      <p className="sr-only" aria-live="polite">
        {timeRemaining === 60 ? 'One minute remaining' : timeRemaining === 30 ? '30 seconds remaining' : ''}
      </p>

      <main className="flex-1 grid gap-4 p-4 lg:grid-cols-2 min-h-0">
        {/* Left: the conversation */}
        <section className="order-2 lg:order-1 flex flex-col min-h-0 rounded-2xl border border-border/60 bg-card">
          <div className="flex items-center gap-2 border-b border-border/60 px-5 py-3">
            <h2 className="text-sm font-semibold">Conversation</h2>
            <Button variant="ghost" size="sm" className="ml-auto" onClick={replay} aria-label="Replay question">
              <Volume2 className={cn('h-4 w-4 mr-1.5', aiSpeaking && 'text-primary')} aria-hidden /> Replay
            </Button>
          </div>
          <ol className="flex-1 overflow-y-auto space-y-4 px-5 py-4 text-sm" aria-label="Conversation transcript" aria-live="polite">
            {messages.map((m, i) => (
              <li key={i} className={cn('flex', m.role === 'user' && 'justify-end')}>
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-3 leading-relaxed',
                    m.role === 'ai' ? 'bg-muted rounded-tl-md' : 'bg-primary text-primary-foreground rounded-tr-md',
                  )}
                >
                  <span className={cn('block text-2xs font-semibold mb-1', m.role === 'ai' ? 'text-muted-foreground' : 'opacity-80')}>
                    {m.role === 'ai' ? 'Interviewer' : 'You'}
                  </span>
                  {m.text}
                </div>
              </li>
            ))}
            {listening === 'transcribing' && (
              <li className="flex justify-end">
                <div className="rounded-2xl rounded-tr-md bg-primary/10 px-4 py-3 text-muted-foreground">Writing down your answer…</div>
              </li>
            )}
            <li ref={chatEnd} aria-hidden />
          </ol>
          <div className="border-t border-border/60 p-4 space-y-2">
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={voiceSupported ? 'Speak your answer, or type it here…' : 'Type your answer…'}
              aria-label="Your answer"
              rows={2}
              disabled={sending || aiSpeaking}
            />
            <div className="flex items-center gap-2">
              {listening === 'hearing' && (
                <Button variant="outline" size="sm" onClick={finishSegment}>
                  I&apos;m done
                </Button>
              )}
              <Button className="ml-auto" size="sm" onClick={submit} disabled={!draft.trim() || sending || aiSpeaking}>
                <Send className="h-4 w-4 mr-2" aria-hidden /> Send (Ctrl+Enter)
              </Button>
            </div>
          </div>
        </section>

        {/* Right: the interviewer and you */}
        <aside className="order-1 lg:order-2 flex flex-col gap-4 min-h-0">
          <div className="relative flex flex-1 min-h-0 flex-col items-center justify-center rounded-2xl border border-border/60 bg-card px-6 py-6">
            <AiOrb state={orbState} getLevel={orbLevel} />
            <p className="mt-2 text-sm font-medium" aria-live="polite">
              {orbState === 'speaking'
                ? 'Interviewer is speaking'
                : orbState === 'thinking'
                  ? 'Thinking…'
                  : orbState === 'listening'
                    ? 'Listening to you'
                    : 'Type your answer'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground text-center">
              {!voiceSupported || voiceOff
                ? 'Voice is unavailable here. Type and press Ctrl+Enter.'
                : orbState === 'speaking'
                  ? 'Listen to the question. You can answer when it finishes.'
                  : orbState === 'thinking'
                    ? 'One moment.'
                    : 'Speak naturally. Your answer sends after a 4-second pause.'}
            </p>
          </div>
          <div className="relative aspect-video w-full shrink-0 self-center overflow-hidden rounded-2xl border border-border/60 bg-muted lg:h-[32vh] lg:w-auto">
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover -scale-x-100" />
            <span className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-xs font-semibold backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-rose" aria-hidden /> Live
            </span>
            <div
              role="meter"
              aria-label="Microphone level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={0}
              className="absolute bottom-3 left-3 right-3 h-1.5 rounded-full bg-background/60 overflow-hidden"
            >
              <div ref={meterRef} className="h-full bg-primary transition-[width] duration-75" style={{ width: 0 }} />
            </div>
          </div>
          <p className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><Video className="h-3.5 w-3.5" aria-hidden /> Random camera photos</span>
            <span className="flex items-center gap-1.5"><MonitorUp className="h-3.5 w-3.5" aria-hidden /> Random screenshots</span>
          </p>
        </aside>
      </main>

      {blocked && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="blocked-title" className="fixed inset-0 z-50 bg-background/95 flex items-center justify-center p-4">
          <Card className="w-full max-w-md">
            <CardContent className="p-8 text-center space-y-4">
              <AlertCircle className="h-10 w-10 text-rose mx-auto" aria-hidden />
              <h2 id="blocked-title" className="text-xl font-bold">Interview paused</h2>
              <p className="text-sm text-muted-foreground">
                {blocked} This has been logged for the hiring team. Fix it to continue; the timer keeps running.
              </p>
              {/camera|microphone/i.test(blocked) ? (
                <p className="text-sm">Reconnect your device and reload this page to continue.</p>
              ) : (
                <Button onClick={resume}>Continue interview</Button>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
