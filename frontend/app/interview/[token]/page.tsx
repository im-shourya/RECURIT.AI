'use client'

import { useState, useEffect, useRef, useCallback, useMemo, use } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  AlertCircle,
  ArrowUp,
  CheckCircle,
  Circle,
  Clock,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
  Send,
  Settings,
  ShieldCheck,
  Video,
  Volume2,
  XCircle,
} from '@/components/icons'
import { cn } from '@/lib/utils'
import { api, type InterviewAnswerResponse, type InterviewPhase } from '@/lib/api'
import { AiOrb, type OrbState } from '@/components/interview/ai-orb'
import { GrainLayer, type GrainLayerHandle } from '@/components/interview/grain-layer'
import { IntroMorph } from '@/components/interview/intro-morph'
import { GlyphFloor } from '@/components/interview/glyph-floor'
import { audioType, useVoiceAnswer, yesOrNo } from './useVoiceAnswer'
import { useSnapshots } from './useSnapshots'

const ROUNDS: Record<string, { name: string; badge: string }> = {
  intro: { name: 'Introduction', badge: 'bg-primary-subtle border-primary/20' },
  project: { name: 'Project', badge: 'bg-info/12 text-info border-info/20' },
  domain: { name: 'Domain knowledge', badge: 'bg-secondary text-foreground border-border' },
  closing: { name: 'Wrap-up', badge: 'bg-muted text-muted-foreground border-border' },
}
// After the last question: replies are noted for the hiring team, not answers.
const CLOSING_PHASES = new Set<InterviewPhase>(['wrap_up', 'more', 'confirm_end'])
// Mirrors the server's line, which is what gets spoken.
// Printing pace of an interviewer message when there is no voice to follow.
const WORDS_PER_SECOND = 3.2
const OUT_OF_TIME = "We're out of time. Thank you for your answers."

type Stage =
  | 'checking' | 'unavailable' | 'briefing' | 'devices'
  | 'interview' | 'processing' | 'complete' | 'failed'
type Message = { role: 'ai' | 'user'; text: string; phase?: InterviewPhase }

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
        <CheckCircle className="h-5 w-5 text-success shrink-0" aria-hidden />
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

// How long to wait for the server's voice before the browser reads the line instead.
const VOICE_WAIT_MS = 4000
// Browser noise suppression and echo cancellation keep room noise out of the answer.
const MIC = { noiseSuppression: true, echoCancellation: true, autoGainControl: true }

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
  const [phase, setPhase] = useState<InterviewPhase>('greeting')
  // confirm_end with the closing turns used up: only ending is left.
  const [endOnly, setEndOnly] = useState(false)
  const [questionNo, setQuestionNo] = useState(1)
  const [totalQuestions, setTotalQuestions] = useState(0)
  const [draft, setDraft] = useState('')
  const [aiSpeaking, setAiSpeaking] = useState(false)
  const [sending, setSending] = useState(false)
  const [starting, setStarting] = useState(false)
  const [blocked, setBlocked] = useState('') // why the interview is paused
  const [endError, setEndError] = useState('')
  const [confirmingEnd, setConfirmingEnd] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const meterRef = useRef<HTMLDivElement>(null)
  // Levels the orb reads every frame: the candidate's mic, and the interviewer's voice.
  const micLevel = useRef(0)
  const chatEnd = useRef<HTMLLIElement>(null)
  const grains = useRef<GrainLayerHandle>(null)
  const [muted, setMuted] = useState(false)
  const mutedRef = useRef(false)
  const [pending, setPending] = useState(false) // spoken words are in the draft and will be sent
  const pendingRef = useRef(false)
  const [introDone, setIntroDone] = useState(false)
  const meterCtx = useRef<AudioContext | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [inUse, setInUse] = useState<{ video?: string; audio?: string }>({})
  const aiAudio = useRef<{ ctx: AudioContext; analyser: AnalyserNode; data: Uint8Array; wired: WeakSet<HTMLAudioElement> } | null>(null)
  const camStream = useRef<MediaStream | null>(null)
  const screenStream = useRef<MediaStream | null>(null)
  const screenVideo = useRef<HTMLVideoElement | null>(null)
  const questionAudio = useRef<HTMLAudioElement | null>(null)
  const speakingRef = useRef(false)
  const sendingRef = useRef(false)
  const stageRef = useRef<Stage>('checking')
  const endingRef = useRef(false)
  const draftRef = useRef('')
  const timeRemainingRef = useRef(30 * 60)
  const phaseRef = useRef<InterviewPhase>('greeting')
  const endOnlyRef = useRef(false)
  useEffect(() => {
    stageRef.current = stage
    draftRef.current = draft
    phaseRef.current = phase
    endOnlyRef.current = endOnly
    pendingRef.current = pending
  }, [stage, draft, phase, endOnly, pending])

  const { listening, onLevel, finishSegment, stopSegment, resetSilence } = useVoiceAnswer({
    token,
    stream: camStream,
    speakingRef,
    canListen: () => stageRef.current === 'interview' && !voiceOff && !sendingRef.current && !mutedRef.current,
    // Each chunk is added as soon as it is written down, so the words appear while the candidate speaks.
    onText: (text) => {
      draftRef.current = `${draftRef.current} ${text}`.trim()
      setDraft(draftRef.current)
      setPending(true)
    },
    // The pause was long enough and every chunk is in: send the whole answer.
    onFinal: () => {
      if (phaseRef.current === 'confirm_end') {
        const said = draftRef.current
        draftRef.current = ''
        setDraft('')
        setPending(false)
        return decide(said)
      }
      if (pendingRef.current) submit()
    },
    onUnavailable: () => {
      setVoiceOff(true)
      toast.error('Voice transcription is unavailable. Please type your answer.')
    },
  })
  const snapNow = useSnapshots(token, stage === 'interview', videoRef, screenVideo)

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
      window.speechSynthesis?.cancel()
      aiAudio.current?.ctx.close().catch(() => undefined)
      camStream.current?.getTracks().forEach((t) => t.stop())
      screenStream.current?.getTracks().forEach((t) => t.stop())
      meterCtx.current?.close().catch(() => undefined)
    }
  }, [])

  // ── Camera, microphone and level meter ──
  const startCamera = useCallback(async (constraints: MediaStreamConstraints = { video: true, audio: MIC }) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
      stream.getAudioTracks().forEach((t) => (t.enabled = !mutedRef.current)) // a switch keeps the mute
      camStream.current = stream
      setInUse({
        video: stream.getVideoTracks()[0]?.getSettings().deviceId,
        audio: stream.getAudioTracks()[0]?.getSettings().deviceId,
      })
      if (videoRef.current) videoRef.current.srcObject = stream
      stream.getTracks().forEach((track) => {
        const kind = track.kind === 'video' ? 'camera_off' : 'mic_off'
        track.onended = () => {
          flag(kind)
          setBlocked(track.kind === 'video' ? 'Your camera turned off.' : 'Your microphone turned off.')
        }
      })
      // Mic level, drawn straight to the DOM so it does not re-render the page.
      meterCtx.current?.close().catch(() => undefined)
      const ctx = new AudioContext()
      meterCtx.current = ctx
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 256
      ctx.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.fftSize)
      const draw = () => {
        if (camStream.current !== stream) return // ended, or replaced by another device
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
        onLevel(level)
        requestAnimationFrame(draw)
      }
      draw()
      // Device names are only readable once permission is granted.
      navigator.mediaDevices.enumerateDevices().then(setDevices).catch(() => undefined)
      setCamOk(true)
      return true
    } catch {
      setCamOk(false)
      return false
    }
  }, [flag, onLevel])

  // Mute is the candidate's choice: answers can still be typed. Logged for the
  // hiring team like any other device change, never an automatic fail.
  const toggleMute = useCallback(() => {
    const next = !mutedRef.current
    mutedRef.current = next
    setMuted(next)
    camStream.current?.getAudioTracks().forEach((t) => (t.enabled = !next))
    if (next) flag('mic_off', 'muted by the candidate')
  }, [flag])

  // Swap the camera or microphone, keeping the other one.
  const switchDevice = useCallback(
    async (kind: 'videoinput' | 'audioinput', deviceId: string) => {
      const old = camStream.current
      const inUse = (k: string) => old?.getTracks().find((t) => t.kind === k)?.getSettings().deviceId
      const video = kind === 'videoinput' ? deviceId : inUse('video')
      const audio = kind === 'audioinput' ? deviceId : inUse('audio')
      // Ended on purpose: not a "camera off" integrity event.
      old?.getTracks().forEach((t) => {
        t.onended = null
        t.stop()
      })
      const picked = await startCamera({
        video: video ? { deviceId: { exact: video } } : true,
        audio: audio ? { ...MIC, deviceId: { exact: audio } } : MIC,
      })
      if (!picked) {
        toast.error("That device couldn't be opened. Switched back to the default one.")
        if (!(await startCamera())) setBlocked('Your camera or microphone could not be opened.')
      }
    },
    [startCamera],
  )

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
      resetSilence()
    }
    audio.onended = done
    audio.onerror = done
    audio.currentTime = 0
    audio.play().catch(done)
  }, [resetSilence])

  // Fallback voice: the browser reads the line while the mic ignores sound, as with the server voice.
  const speakInBrowser = useCallback(
    (text: string) => {
      if (!('speechSynthesis' in window)) return
      speakingRef.current = true
      setAiSpeaking(true)
      const done = () => {
        speakingRef.current = false
        setAiSpeaking(false)
        resetSilence()
      }
      const line = new SpeechSynthesisUtterance(text)
      line.onend = done
      line.onerror = done
      window.speechSynthesis.cancel()
      window.speechSynthesis.speak(line)
    },
    [resetSilence],
  )

  const say = useCallback(
    async (text: string, phase?: InterviewPhase) => {
      // The server speaks whichever line is current, so the text cannot drift.
      // The text appears when the voice starts, not seconds before it.
      // The server voice can take 20 seconds or fail; after a few seconds the browser's own voice reads the line.
      const slow = Symbol()
      const got = await Promise.race([
        api.getQuestionAudio(token).catch(() => null),
        new Promise<typeof slow>((r) => window.setTimeout(() => r(slow), VOICE_WAIT_MS)),
      ])
      if (got && got !== slow) playAudio(new Audio(URL.createObjectURL(got)))
      else {
        playAudio(null)
        speakInBrowser(text)
      }
      setMessages((m) => [...m, { role: 'ai', text, phase }])
    },
    [token, playAudio, speakInBrowser],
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

  // The interviewer's voice as a waveform, for the glyph floor.
  const aiWave = useCallback((): Uint8Array | null => {
    const a = aiAudio.current
    if (!speakingRef.current || !a) return null
    a.analyser.getByteTimeDomainData(a.data as Uint8Array<ArrayBuffer>)
    return a.data
  }, [])

  // How far through its line the voice is (0..1), so the words print as it speaks; null = no voice.
  const speechProgress = useCallback((): number | null => {
    const a = questionAudio.current
    if (!a) return null
    if (a.ended) return 1
    return speakingRef.current && Number.isFinite(a.duration) && a.duration > 0 ? a.currentTime / a.duration : null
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
    stopSegment()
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
  }, [token, stopSegment])

  // Keep the newest message in view.
  useEffect(() => {
    chatEnd.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [messages.length, listening, sending])

  // At zero the interviewer says so, then the interview ends.
  const timeUp = useCallback(async () => {
    await say(OUT_OF_TIME)
    const until = Date.now() + 8000
    while (speakingRef.current && Date.now() < until) await new Promise((r) => setTimeout(r, 250))
    endInterview()
  }, [say, endInterview])

  // ── Timer: counts from a fixed deadline and ends the interview at zero ──
  useEffect(() => {
    if (stage !== 'interview') return
    const deadline = Date.now() + timeRemainingRef.current * 1000
    const interval = setInterval(() => {
      const left = Math.max(0, Math.round((deadline - Date.now()) / 1000))
      setTimeRemaining(left)
      if (left === 0) {
        clearInterval(interval)
        timeUp()
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [stage, timeUp])

  // ── What the server said next. Only /end (a person's choice or the timer) ends it. ──
  const next = useCallback(
    async (res: InterviewAnswerResponse) => {
      phaseRef.current = res.phase
      endOnlyRef.current = res.phase === 'confirm_end' && res.is_last
      setPhase(res.phase)
      setEndOnly(endOnlyRef.current)
      if (res.round_name in ROUNDS) setRound(res.round_name)
      if (res.phase === 'question') setQuestionNo((n) => n + 1)
      await say(res.next_question, res.phase)
    },
    [say],
  )

  // ── Send one answer. Only the final text goes to the server. ──
  const submit = useCallback(async () => {
    setPending(false)
    const answer = draftRef.current.trim()
    if (!answer || sendingRef.current || speakingRef.current || phaseRef.current === 'confirm_end') return
    sendingRef.current = true
    setSending(true)
    setMessages((m) => [...m, { role: 'user', text: answer, phase: phaseRef.current }])
    setDraft('')
    draftRef.current = ''
    try {
      await next(await api.submitAnswer(token, { answer_text: answer }))
    } catch (err) {
      setDraft(answer)
      setMessages((m) => m.slice(0, -1))
      toast.error(err instanceof Error ? err.message : 'Your answer was not sent. Please try again.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }, [token, next])

  // "I have something to add": not stored as an answer.
  const addMore = useCallback(async () => {
    if (sendingRef.current || endOnlyRef.current) return
    sendingRef.current = true
    setSending(true)
    try {
      await next(await api.submitAnswer(token, { answer_text: '', intent: 'more' }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Please try again.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }, [token, next])

  // A spoken reply to "end the interview now?". Anything unclear repeats the question.
  const decide = useCallback(
    (text: string) => {
      const answer = yesOrNo(text)
      if (answer === 'yes') endInterview()
      else if (answer === 'no' && !endOnlyRef.current) addMore()
      else {
        toast('Please say yes or no, or use the buttons.')
        playAudio(questionAudio.current)
      }
    },
    [endInterview, addMore, playAudio],
  )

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
      setPhase(res.phase)
      say(res.first_question, res.phase)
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

  if (stage === 'checking') return shell(<Spinner className="h-8 w-8 text-link" />)

  if (stage === 'unavailable')
    return shell(
      <Card className="w-full max-w-md border-border/50">
        <CardContent className="p-8 text-center">
          <AlertCircle className="h-10 w-10 text-rose mx-auto mb-4" aria-hidden />
          <h1 className="text-xl font-semibold mb-2">This interview link cannot be used</h1>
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
      [<Send key="i" className="h-4 w-4" aria-hidden />, 'Answer by speaking; a short pause sends it. Or type and press Enter.'],
      [<Clock key="i" className="h-4 w-4" aria-hidden />, `Up to ${minutes} minutes. Take your time; you can replay any question.`],
      [<CheckCircle key="i" className="h-4 w-4" aria-hidden />, 'At the end you can ask questions; the interview ends when you say so.'],
    ]
    const rules: Array<[React.ReactNode, string]> = [
      [<Video key="i" className="h-4 w-4" aria-hidden />, 'Camera and microphone stay on. Random photos, no continuous video.'],
      [<MonitorUp key="i" className="h-4 w-4" aria-hidden />, 'Share your entire screen. Random screenshots are taken.'],
      [<Monitor key="i" className="h-4 w-4" aria-hidden />, 'One screen, full screen. Leaving the tab is logged for a person to review.'],
      [<ShieldCheck key="i" className="h-4 w-4" aria-hidden />, 'Phones and other apps away; camera photos are checked for phones. Nothing is rejected automatically.'],
    ]
    const row = ([icon, text]: [React.ReactNode, string], k: number) => (
      <li key={k} className="flex items-start gap-3">
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-link">{icon}</span>
        <span className="text-sm leading-snug">{text}</span>
      </li>
    )
    return shell(
      <div className="w-full max-w-5xl">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight">Before you begin{driveName ? `: ${driveName}` : ''}</h1>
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
                <ShieldCheck className="h-4 w-4 text-link" aria-hidden /> Your data and consent
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                AI scores your answers as advice; a person makes every decision. We never detect emotions or lies or
                identify faces or voices. We count faces and check for phones in camera photos. Your voice is turned into text and not kept.
                Photos and screenshots are seen only by the hiring team and deleted 60 days after the interview. Reply
                to your invitation email to ask for access, deletion, or another way to interview without a camera;
                asking never counts against you.
              </p>
              <div className="space-y-3">
                {(
                  [
                    ['media', 'Random camera photos, checked for the number of faces and for phones.'],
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
                <div ref={meterRef} className="h-full bg-success transition-[width] duration-75" style={{ width: 0 }} />
              </div>
            </div>
            <DevicePicker devices={devices} inUse={inUse} onPick={switchDevice} />
          </div>
          <div className="space-y-4">
            <h1 className="text-xl font-semibold">Device check</h1>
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
                <Button variant="outline" onClick={() => startCamera()}>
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
        <Spinner className="h-8 w-8 text-link mx-auto" />
        <p className="text-sm text-muted-foreground">Saving your interview. Please keep this page open.</p>
      </div>,
    )

  if (stage === 'failed')
    return shell(
      <Card className="w-full max-w-md border-border/50">
        <CardContent className="p-8 text-center">
          <AlertCircle className="h-10 w-10 text-rose mx-auto mb-4" aria-hidden />
          <h1 className="text-xl font-semibold mb-2">Your interview has not been saved yet</h1>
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
          <CheckCircle className="h-12 w-12 text-success mx-auto" aria-hidden />
          <h1 className="text-2xl font-semibold">Interview complete</h1>
          <p className="text-muted-foreground text-sm">
            Thank you. The hiring team will review your interview and contact you by email.
          </p>
          <p className="text-xs text-muted-foreground">You can close this page now.</p>
        </CardContent>
      </Card>,
    )

  // ── Interview room ──
  const orbState: OrbState = aiSpeaking
    ? 'speaking'
    : sending
      ? 'thinking'
      : voiceSupported && !voiceOff && !muted
        ? 'listening'
        : 'idle'
  const status =
    orbState === 'speaking'
      ? 'Speaking'
      : orbState === 'thinking'
        ? 'Thinking'
        : phase === 'confirm_end'
          ? 'Waiting for your decision'
          : orbState === 'listening'
            ? 'Listening'
            : 'Type your answer'
  const lastAi = messages.findLastIndex((m) => m.role === 'ai')
  // The room comes in once the opening ball has landed.
  const enter = introDone ? 'animate-in fade-in duration-500 [animation-fill-mode:both] motion-reduce:animate-none' : 'opacity-0'

  return (
    <div id="main-content" className="relative isolate flex min-h-screen flex-col overflow-hidden bg-background lg:h-screen">
      {/* A dune of glyphs along the bottom that heaves with the voice. Decorative. */}
      <GrainLayer ref={grains} />
      {!introDone && <IntroMorph target={chatEnd as React.RefObject<HTMLElement | null>} onDone={() => setIntroDone(true)} />}
      <GlyphFloor speaking={aiSpeaking} getLevel={orbLevel} getWave={aiWave} className="absolute inset-x-0 bottom-0 -z-10 h-[24vh] w-full opacity-80" />

      {/* Entrance: the orb assembles first, then this bar drops in. */}
      <header className={`${enter} slide-in-from-top-6 [animation-delay:450ms] flex items-center gap-3 px-5 py-4 lg:px-10 lg:py-5`}>
        <p className="min-w-0 truncate text-sm">
          <span className="font-semibold tracking-tight">RECRUIT<span className="text-link">.AI</span></span>
          {driveName && (
            <>
              <span className="mx-2 text-muted-foreground" aria-hidden>·</span>
              <span className="text-muted-foreground">{driveName}</span>
            </>
          )}
        </p>
        <span
          className={cn(
            'ml-auto flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-mono tabular-nums transition-colors duration-300',
            timeRemaining <= 30
              ? 'bg-destructive-subtle border-destructive/30'
              : timeRemaining <= 60
                ? 'bg-warning-subtle border-warning/30'
                : 'border-border bg-card text-foreground',
          )}
          aria-label={`Time remaining ${formatTime(timeRemaining)}`}
        >
          <Clock className="h-3.5 w-3.5" aria-hidden /> {formatTime(timeRemaining)}
        </span>
        {/* An in-page dialog: a native confirm() blurs the window, which the
            integrity checks would log against the candidate. */}
        <Button
          variant="outline"
          className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setConfirmingEnd(true)}
        >
          <span className="sm:hidden">End</span>
          <span className="hidden sm:inline">End interview</span>
        </Button>
      </header>
      <p className="sr-only" aria-live="polite">
        {timeRemaining === 60 ? 'One minute remaining' : timeRemaining === 30 ? '30 seconds remaining' : ''}
      </p>

      <main className="grid min-h-0 flex-1 gap-6 px-5 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:gap-10 lg:px-10 lg:pb-24">
        {/* The interviewer: the orb on top, the conversation as a chat, your answer box */}
        <section aria-label="Interviewer" className="order-2 flex min-h-[60vh] flex-col gap-3 lg:order-1 lg:min-h-0">
          <div className={`${enter} slide-in-from-bottom-2 [animation-delay:800ms] min-h-0 flex-1 overflow-y-auto`}>
            {/* Short conversations sit at the bottom, next to the answer box */}
            <ol className="flex min-h-full flex-col justify-end gap-2.5 py-2 text-sm" aria-label="Conversation" aria-live="polite">
              {messages.map((m, i) => (
                <li key={i} className={cn('flex items-start gap-2.5 animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none', m.role === 'user' && 'justify-end')}>
                  {/* The interviewer's picture: the live orb on its newest message (one GPU canvas),
                      the same space on older ones so the bubbles line up. */}
                  {m.role === 'ai' &&
                    (i === lastAi ? (
                      <AiOrb state={orbState} getLevel={orbLevel} className="aspect-square w-9 shrink-0" />
                    ) : (
                      <span className="w-9 shrink-0" aria-hidden />
                    ))}
                  <div
                    className={cn(
                      'max-w-[85%] rounded-2xl px-3.5 py-2 leading-relaxed',
                      m.role === 'ai' ? 'ai-unfold rounded-tl-md border border-border bg-card/90 backdrop-blur' : 'rounded-tr-md bg-primary text-primary-foreground',
                    )}
                  >
                    {m.role === 'ai' && m.phase === 'follow_up' && (
                      <span className="mb-0.5 block text-2xs font-semibold text-muted-foreground">Follow-up</span>
                    )}
                    {m.role === 'ai' ? (
                      <Words text={m.text} live={i === lastAi} hold={!introDone} getProgress={speechProgress} grains={grains} />
                    ) : (
                      m.text
                    )}
                    {i === lastAi && (
                      <button
                        type="button"
                        onClick={replay}
                        className="mt-1 flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                      >
                        <Volume2 className={cn('h-3.5 w-3.5', aiSpeaking && 'text-link')} aria-hidden /> Replay
                      </button>
                    )}
                  </div>
                </li>
              ))}
              {/* What is happening right now, as the next bubble */}
              {pending && draft.trim() && (
                <li className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-tr-md bg-primary/75 px-3.5 py-2 leading-relaxed text-primary-foreground">
                    {draft}
                    {listening === 'hearing' && (
                      <span className="mt-0.5 flex items-center gap-1.5 text-2xs opacity-80">
                        <span className="size-1.5 rounded-full bg-success animate-pulse motion-reduce:animate-none" aria-hidden /> Listening…
                      </span>
                    )}
                  </div>
                </li>
              )}
              {listening === 'hearing' && !pending && (
                <li className="flex justify-end">
                  <span className="flex items-center gap-2 rounded-2xl rounded-tr-md bg-primary/12 px-3.5 py-2 text-muted-foreground">
                    <span className="size-1.5 rounded-full bg-success animate-pulse motion-reduce:animate-none" aria-hidden /> Listening…
                  </span>
                </li>
              )}
              {sending && (
                <li className="flex pl-[2.875rem]">
                  <span className="flex items-center gap-2 rounded-2xl rounded-tl-md border border-border bg-card/90 px-3.5 py-2.5">
                    <Dots />
                  </span>
                </li>
              )}
              <li ref={chatEnd} aria-hidden />
            </ol>
          </div>

          <div className={`${enter} [animation-delay:900ms] shrink-0 space-y-2`}>
            {phase === 'confirm_end' && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="End the interview?">
                <Button size="sm" onClick={endInterview} disabled={sending}>
                  Yes, end interview
                </Button>
                {!endOnly && (
                  <Button size="sm" variant="outline" onClick={addMore} disabled={sending || aiSpeaking}>
                    I have something to add
                  </Button>
                )}
              </div>
            )}
            {/* The answer box: one pill, the field and a round send button */}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                submit()
              }}
              className="flex items-end gap-1.5 rounded-[1.75rem] border border-border bg-card p-1.5 pl-5 shadow-elevation-2 transition-[border-color,box-shadow] duration-200 focus-within:border-ring/60"
            >
              <textarea
                value={draft}
                onChange={(e) => {
                  setPending(false)
                  setDraft(e.target.value)
                }}
                // Text that arrives without typing: flag it and photograph the candidate and screen now.
                onPaste={(e) => {
                  flag('paste_detected', `${e.clipboardData.getData('text').length} characters pasted`)
                  snapNow()
                }}
                onDrop={() => {
                  flag('paste_detected', 'text dropped into the answer')
                  snapNow()
                }}
                onKeyDown={(e) => {
                  // Enter sends, Shift+Enter starts a new line, as in a chat.
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    submit()
                  }
                }}
                placeholder={voiceSupported && !muted ? 'Speak your answer, or type it here…' : 'Type your answer…'}
                aria-label="Your answer"
                rows={1}
                disabled={sending || aiSpeaking || phase === 'confirm_end'}
                className="max-h-32 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-base outline-none [field-sizing:content] placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
              />
              {listening === 'hearing' && (
                <Button type="button" variant="ghost" size="sm" className="mb-1 shrink-0 rounded-full" onClick={finishSegment}>
                  I&apos;m done
                </Button>
              )}
              <Button
                type="submit"
                size="icon"
                className="size-10 shrink-0 rounded-full"
                aria-label="Send answer"
                disabled={!draft.trim() || sending || aiSpeaking || phase === 'confirm_end'}
              >
                <ArrowUp className="h-4 w-4" aria-hidden />
              </Button>
            </form>
            <p className="pl-5 text-xs leading-snug text-muted-foreground">
              {!voiceSupported || voiceOff
                ? 'Voice is unavailable here. Type and press Enter.'
                : muted
                  ? 'Your microphone is muted. Unmute it on the video, or type and press Enter.'
                  : orbState === 'speaking'
                    ? 'You can answer when the question finishes.'
                    : phase === 'confirm_end'
                      ? 'Say yes or no, or use the buttons.'
                      : 'Speak naturally; a short pause sends it. Or type and press Enter.'}
            </p>
          </div>
        </section>

        {/* You, on camera, with the call controls on the video */}
        <section aria-label="Your camera" className={`${enter} zoom-in-95 [animation-delay:250ms] order-1 flex min-h-0 flex-col justify-center gap-3 lg:order-2`}>
          <div className="relative aspect-video w-full overflow-hidden rounded-3xl border border-border bg-muted shadow-elevation-3">
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover -scale-x-100" />
            <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-xs font-semibold backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-destructive" aria-hidden /> Live
            </span>
            <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
              <p className="liquid-glass flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm font-medium" aria-live="polite">
                <span
                  aria-hidden
                  className={cn(
                    'size-2 rounded-full',
                    muted
                      ? 'bg-destructive'
                      : orbState === 'listening'
                        ? 'bg-success animate-pulse motion-reduce:animate-none'
                        : orbState === 'speaking'
                          ? 'bg-foreground'
                          : 'bg-muted-foreground',
                  )}
                />
                {muted
                  ? "You're muted"
                  : orbState === 'speaking'
                    ? 'Interviewer is speaking'
                    : status}
              </p>
              <div className="liquid-glass flex items-center gap-1 rounded-2xl border p-1">
                <span
                  role="meter"
                  aria-label="Microphone level"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={0}
                  className="ml-2 h-1.5 w-10 overflow-hidden rounded-full bg-muted"
                >
                  <span ref={meterRef} className="block h-full bg-success transition-[width] duration-75" style={{ width: 0 }} />
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className={cn('size-9 rounded-xl', muted && 'bg-destructive/15 text-destructive hover:bg-destructive/20 hover:text-destructive')}
                  aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
                  aria-pressed={muted}
                  onClick={toggleMute}
                >
                  {muted ? <MicOff className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
                </Button>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button variant="ghost" size="icon" className="size-9 rounded-xl" aria-label="Camera and microphone settings">
                      <Settings className="h-4 w-4" aria-hidden />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-72">
                    <DevicePicker devices={devices} inUse={inUse} onPick={switchDevice} />
                  </PopoverContent>
                </Popover>
              </div>
            </div>
          </div>
          <p className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><Video className="h-3.5 w-3.5" aria-hidden /> Random camera photos</span>
            <span className="flex items-center gap-1.5"><MonitorUp className="h-3.5 w-3.5" aria-hidden /> Random screenshots</span>
          </p>
        </section>
      </main>

      <Dialog open={confirmingEnd} onOpenChange={setConfirmingEnd}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>End the interview now?</DialogTitle>
            <DialogDescription>
              Your answers so far are submitted to the hiring team. You can&apos;t come back to this interview afterwards.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="outline">Keep going</Button>
            </DialogClose>
            <Button
              variant="destructive"
              onClick={() => {
                setConfirmingEnd(false)
                endInterview()
              }}
            >
              End interview
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {blocked && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="blocked-title" className="fixed inset-0 z-50 bg-background/95 flex items-center justify-center p-4">
          <Card className="w-full max-w-md">
            <CardContent className="p-8 text-center space-y-4">
              <AlertCircle className="h-10 w-10 text-rose mx-auto" aria-hidden />
              <h2 id="blocked-title" className="text-xl font-semibold">Interview paused</h2>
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

/**
 * An interviewer message, printed as the interviewer speaks it: the next word
 * appears as the voice reaches it (about three words a second without a
 * voice), carried up from the glyph floor by grains. Older messages are shown
 * whole. Screen readers get the full text at once.
 */
function Words({
  text,
  live,
  hold = false,
  getProgress,
  grains,
}: {
  text: string
  live: boolean
  /** Wait to start printing (the opening is still playing). */
  hold?: boolean
  getProgress: () => number | null
  grains: React.RefObject<GrainLayerHandle | null>
}) {
  const words = useMemo(() => text.split(/\s+/).filter(Boolean), [text])
  const [shown, setShown] = useState(0)
  const [reduced] = useState(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  // Older messages, and every message under reduced motion, show whole.
  const count = live && !reduced ? shown : words.length
  useEffect(() => {
    if (hold || !live || reduced) return
    const start = performance.now()
    let raf = 0
    const tick = () => {
      const p = getProgress()
      const n = p === null ? Math.floor(((performance.now() - start) / 1000) * WORDS_PER_SECOND) + 1 : Math.ceil(p * words.length)
      setShown((s) => Math.max(s, Math.min(words.length, n)))
      if (n < words.length) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [live, hold, reduced, words.length, getProgress])

  return (
    <>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        {words.slice(0, count).map((w, i) => (
          <span key={i}>
            <span
              className="ai-word"
              ref={(el) => {
                if (!el || el.dataset.sent || !live) return
                el.dataset.sent = '1'
                // The word sharpens in as its grains land.
                const ms = grains.current?.launch(el) ?? 0
                el.style.animationDelay = `${Math.max(0, ms - 140)}ms`
              }}
            >
              {w}
            </span>{' '}
          </span>
        ))}
      </span>
    </>
  )
}

/** Three dots that pulse in turn while the interviewer works. */
function Dots() {
  return (
    <span className="flex gap-1" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-1.5 rounded-full bg-muted-foreground animate-dot-pulse" style={{ animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
  )
}

/** Camera and microphone choice; switching keeps the other device as it is. */
function DevicePicker({
  devices,
  inUse,
  onPick,
  only,
}: {
  devices: MediaDeviceInfo[]
  /** The device ids the current stream uses. */
  inUse: { video?: string; audio?: string }
  onPick: (kind: 'videoinput' | 'audioinput', deviceId: string) => void
  /** Just one of the two lists (the in-call camera and mic buttons). */
  only?: 'videoinput' | 'audioinput'
}) {
  const kinds = [
    { kind: 'videoinput' as const, track: 'video', label: 'Camera' },
    { kind: 'audioinput' as const, track: 'audio', label: 'Microphone' },
  ].filter((k) => !only || k.kind === only)
  return (
    <div className="space-y-3">
      {kinds.map(({ kind, track, label }) => {
        const list = devices.filter((d) => d.kind === kind && d.deviceId)
        if (!list.length) return null
        const current = inUse[track as 'video' | 'audio']
        return (
          <div key={kind} className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">{label}</Label>
            <Select value={list.some((d) => d.deviceId === current) ? current : list[0].deviceId} onValueChange={(id) => onPick(kind, id)}>
              <SelectTrigger className="w-full" aria-label={label}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {list.map((d, i) => (
                  <SelectItem key={d.deviceId} value={d.deviceId}>
                    {d.label || `${label} ${i + 1}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )
      })}
    </div>
  )
}
