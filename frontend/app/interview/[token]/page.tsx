'use client'

import { useState, useEffect, useRef, useCallback, use } from 'react'
import { toast } from 'sonner'
import { Card, CardContent } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { LoadingScreen, StatusIcon, StatusScreen } from '@/components/status-screen'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertCircle,
  CheckCircle,
  Check,
  Clock,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
  PhoneOff,
  Send,
  ShieldCheck,
  Video,
  Volume2,
  X,
  SearchX,
  Settings,
} from '@/components/icons'
import { cn } from '@/lib/utils'
import { api, type InterviewAnswerResponse, type InterviewPhase } from '@/lib/api'
import { AiOrb, type OrbState } from '@/components/interview/ai-orb'
import { audioType, SILENCE_MS, useVoiceAnswer, yesOrNo } from './useVoiceAnswer'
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

/** One numbered setup step: its state, what to do if it failed, and the button that fixes it. */
function CheckRow({
  step,
  ok,
  label,
  hint,
  action,
}: {
  step: number
  ok: boolean | null
  label: string
  hint?: string
  action?: React.ReactNode
}) {
  return (
    <li className="flex items-start gap-3 py-3.5">
      <span
        className={cn(
          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium tabular-nums',
          ok === true
            ? 'border-success bg-success text-success-foreground'
            : ok === false
              ? 'border-destructive text-destructive'
              : 'border-border text-muted-foreground',
        )}
        aria-hidden
      >
        {ok === true ? <Check className="h-3.5 w-3.5" /> : ok === false ? <X className="h-3.5 w-3.5" /> : step}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">
          {label}
          <span className="sr-only">: {ok === true ? 'done' : ok === false ? 'needs attention' : 'not done yet'}</span>
        </p>
        {hint && (
          <p className={cn('mt-0.5 text-xs', ok === false ? 'text-destructive' : 'text-muted-foreground')}>{hint}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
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
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [inUse, setInUse] = useState<{ video?: string; audio?: string }>({})
  const meterCtx = useRef<AudioContext | null>(null)
  const [screenOk, setScreenOk] = useState<boolean | null>(null)
  const [singleScreen, setSingleScreen] = useState<boolean | null>(null)
  // Only shown after the link check, so the server render never reads it.
  const [voiceSupported] = useState(() => audioType() !== null)
  const [voiceOff, setVoiceOff] = useState(false)
  // The candidate's own pause, unlike voiceOff, which means voice failed.
  const [muted, setMuted] = useState(false)

  // Interview
  const [messages, setMessages] = useState<Message[]>([])
  const [round, setRound] = useState('intro')
  const [phase, setPhase] = useState<InterviewPhase>('greeting')
  // confirm_end with the closing turns used up: only ending is left.
  const [endOnly, setEndOnly] = useState(false)
  // A coding problem: typed only, because a pause in speech would send half a solution.
  const [coding, setCoding] = useState(false)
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
  const codingRef = useRef(false)
  useEffect(() => {
    stageRef.current = stage
    draftRef.current = draft
    phaseRef.current = phase
    endOnlyRef.current = endOnly
  }, [stage, draft, phase, endOnly])

  const { listening, onLevel, finishSegment, stopSegment, resetSilence } = useVoiceAnswer({
    token,
    stream: camStream,
    speakingRef,
    canListen: () => stageRef.current === 'interview' && !voiceOff && !muted && !sendingRef.current && !codingRef.current,
    onText: (text) => {
      if (codingRef.current) return // speech that was still being written down
      if (phaseRef.current === 'confirm_end') return decide(text)
      draftRef.current = `${draftRef.current} ${text}`.trim()
      setDraft(draftRef.current)
      submit()
    },
    onUnavailable: () => {
      setVoiceOff(true)
      toast.error('Voice transcription is unavailable. Please type your answer.')
    },
  })
  useSnapshots(token, stage === 'interview', videoRef, screenVideo)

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
      camStream.current?.getTracks().forEach((t) => t.stop())
      screenStream.current?.getTracks().forEach((t) => t.stop())
    }
  }, [])

  // ── Camera, microphone and level meter ──
  const startCamera = useCallback(async (constraints: MediaStreamConstraints = { video: true, audio: true }) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints)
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

  // Swap the camera or microphone, keeping the other one.
  const switchDevice = useCallback(
    async (kind: 'videoinput' | 'audioinput', deviceId: string) => {
      const old = camStream.current
      const current = (k: string) => old?.getTracks().find((t) => t.kind === k)?.getSettings().deviceId
      const video = kind === 'videoinput' ? deviceId : current('video')
      const audio = kind === 'audioinput' ? deviceId : current('audio')
      // Ended on purpose: not a "camera off" integrity event.
      old?.getTracks().forEach((t) => {
        t.onended = null
        t.stop()
      })
      const picked = await startCamera({
        video: video ? { deviceId: { exact: video } } : true,
        audio: audio ? { deviceId: { exact: audio } } : true,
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

  const say = useCallback(
    async (text: string, phase?: InterviewPhase) => {
      // The server speaks whichever line is current, so the text cannot drift.
      // The text appears when the voice starts, not seconds before it.
      const blob = await api.getQuestionAudio(token).catch(() => null)
      setMessages((m) => [...m, { role: 'ai', text, phase }])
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
  // Pausing drops a half-heard answer instead of sending it.
  const toggleMute = () => {
    if (!muted) stopSegment()
    setMuted(!muted)
  }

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
  }, [messages.length, listening])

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
      codingRef.current = res.kind === 'coding'
      setCoding(codingRef.current)
      if (codingRef.current) stopSegment()
      if (res.round_name in ROUNDS) setRound(res.round_name)
      if (res.phase === 'question') setQuestionNo((n) => n + 1)
      await say(res.next_question, res.phase)
    },
    [say, stopSegment],
  )

  // ── Send one answer. Only the final text goes to the server. ──
  const submit = useCallback(async () => {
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

  if (stage === 'checking') return <LoadingScreen label="Checking your interview link…" />

  if (stage === 'unavailable')
    return (
      <StatusScreen icon={SearchX} title="This interview link can't be used">
        <p>
          {(linkError || 'The link is invalid').replace(/\.?$/, '.')} If you think this is a mistake, reply to the
          email that sent you the link.
        </p>
      </StatusScreen>
    )

  if (stage === 'briefing') {
    const allConsented = consent.media && consent.screen && consent.ai
    const minutes = Math.round(totalTime / 60)
    const how: Array<[React.ReactNode, string]> = [
      [<Volume2 key="i" className="h-4 w-4" aria-hidden />, 'Questions on you, your project and the role, read aloud and shown on screen. How many depends on your answers. Software roles include a coding problem.'],
      [<Send key="i" className="h-4 w-4" aria-hidden />, `Answer by speaking; a ${SILENCE_MS / 1000}-second pause sends it. Or type and press Ctrl+Enter.`],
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
                <ShieldCheck className="h-4 w-4 text-link" aria-hidden /> Your data and consent
              </h2>
              <p className="text-xs leading-relaxed text-muted-foreground">
                AI scores your answers as advice; a person makes every decision. We never detect emotions or lies or
                identify faces or voices. We count faces and check for phones in camera photos. Your voice is turned into text and not kept.
                Photos and screenshots are seen only by the hiring team and deleted 60 days after the interview. Reply
                to your invitation email to ask for access or deletion; asking never counts against you.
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
      <Card className="w-full max-w-4xl border-border/50">
        <CardContent className="grid gap-8 p-6 sm:p-8 md:grid-cols-[1.1fr_1fr]">
          <div className="space-y-3">
            <div className="relative aspect-video overflow-hidden rounded-xl bg-muted">
              <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover -scale-x-100" />
              <span
                className={cn(
                  'absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-black/55 px-2.5 py-1 text-xs text-white backdrop-blur',
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', camOk ? 'bg-success' : 'bg-white/50')} aria-hidden />
                {camOk ? 'Camera on' : camOk === false ? 'Camera blocked' : 'Starting camera…'}
              </span>
            </div>
            <div className="rounded-xl border border-border px-4 py-3">
              <div className="mb-2 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Mic className="h-3.5 w-3.5" aria-hidden /> Microphone
                </span>
                <span className="text-muted-foreground">Say something: the bar should move</span>
              </div>
              <div
                role="meter"
                aria-label="Microphone level"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={0}
                className="h-2 overflow-hidden rounded-full bg-muted"
              >
                <div ref={meterRef} className="h-full bg-success transition-[width] duration-75" style={{ width: 0 }} />
              </div>
            </div>
          </div>

          <div className="flex flex-col">
            <h1 className="text-xl font-semibold tracking-tight">Check your setup</h1>
            <p className="mt-1 text-sm text-muted-foreground">Three quick steps before the interview starts.</p>
            <ol aria-live="polite" className="mt-4 divide-y divide-border">
              <CheckRow
                step={1}
                ok={camOk}
                label="Camera and microphone"
                hint={
                  camOk === false
                    ? 'Blocked. Click the camera icon in the address bar, choose Allow, then Retry.'
                    : 'Your browser asks once; choose Allow.'
                }
                action={
                  camOk === false && (
                    <Button variant="outline" size="sm" onClick={() => startCamera()}>
                      <Video className="h-4 w-4" aria-hidden /> Retry
                    </Button>
                  )
                }
              />
              <CheckRow
                step={2}
                ok={singleScreen}
                label="One screen connected"
                hint={
                  singleScreen === false
                    ? 'Disconnect the extra screen, then Recheck.'
                    : singleScreen === null
                      ? 'Your browser cannot check this. Use one screen only.'
                      : 'Only this screen is connected.'
                }
                action={
                  singleScreen === false && (
                    <Button variant="outline" size="sm" onClick={() => setSingleScreen(!hasExtraScreen())}>
                      <Monitor className="h-4 w-4" aria-hidden /> Recheck
                    </Button>
                  )
                }
              />
              <CheckRow
                step={3}
                ok={screenOk}
                label="Share your entire screen"
                hint={
                  screenOk === false
                    ? 'Choose "Entire screen" in the share dialog, not a window or tab.'
                    : screenOk
                      ? 'Sharing your screen.'
                      : 'Your browser will ask which screen to share.'
                }
                action={
                  screenOk !== true && (
                    <Button variant={screenOk === false ? 'outline' : 'default'} size="sm" onClick={shareScreen}>
                      <MonitorUp className="h-4 w-4" aria-hidden /> Share
                    </Button>
                  )
                }
              />
            </ol>
            {!voiceSupported && (
              <p className="mt-3 rounded-lg bg-muted/60 px-3 py-2 text-xs text-muted-foreground">
                Voice answers do not work in this browser, so you will type your answers. Chrome and Edge support voice.
              </p>
            )}
            <Button className="mt-auto w-full" size="lg" disabled={!ready} loading={starting} onClick={startInterview}>
              {starting ? 'Preparing your questions…' : 'Start interview'}
            </Button>
          </div>
        </CardContent>
      </Card>,
    )
  }

  if (stage === 'processing')
    return <LoadingScreen label="Saving your interview. Please keep this page open." />

  if (stage === 'failed')
    return (
      <StatusScreen
        icon={AlertCircle}
        tone="error"
        title="Your interview has not been saved yet"
        actions={<Button onClick={endInterview}>Try again</Button>}
      >
        <p>
          {endError} Your answers are stored as you give them. Check your connection and try again; please do not
          close this page.
        </p>
      </StatusScreen>
    )

  if (stage === 'complete')
    return (
      <StatusScreen icon={Check} tone="success" title="Interview complete">
        <p>
          You answered{' '}
          {messages.filter((m) => m.role === 'user' && !(m.phase && CLOSING_PHASES.has(m.phase))).length} questions in{' '}
          {formatTime(totalTime - timeRemaining)}. The hiring team will review your interview and contact you by email.
        </p>
        <p className="text-xs">You can close this page now.</p>
      </StatusScreen>
    )

  // ── Interview room ──
  const orbState: OrbState = aiSpeaking
    ? 'speaking'
    : sending || listening === 'transcribing'
      ? 'thinking'
      : voiceSupported && !voiceOff && !muted
        ? 'listening'
        : 'idle'
  const roundInfo = ROUNDS[round] ?? ROUNDS.intro
  const lastQuestion = messages.findLast((m) => m.role === 'ai')
  return (
    <div id="main-content" className="min-h-screen lg:h-screen bg-background flex flex-col">
      <header className="liquid-glass-bar sticky top-0 z-10 flex items-center gap-3 border-b px-4 py-3">
        <span className="hidden text-sm font-semibold tracking-tight lg:inline">
          RECRUIT<span className="text-link">.AI</span>
        </span>
        {driveName && (
          <span className="hidden max-w-[16rem] truncate border-l border-border pl-3 text-sm text-muted-foreground lg:inline">{driveName}</span>
        )}
        <Badge variant="secondary" className={cn('lg:ml-3', roundInfo.badge)}>{roundInfo.name}</Badge>

        {/* Question progress: one segment per question */}
        {!CLOSING_PHASES.has(phase) && (
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="whitespace-nowrap text-sm text-muted-foreground">
              <span className="hidden sm:inline">Question </span>
              <span className="font-mono tabular-nums text-foreground">{Math.min(questionNo, totalQuestions || questionNo)}</span>
              {totalQuestions ? <> of <span className="font-mono tabular-nums">{totalQuestions}</span></> : null}
            </span>
            {totalQuestions > 0 && (
              <span className="hidden gap-1 md:flex" aria-hidden>
                {Array.from({ length: totalQuestions }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-1 w-5 rounded-full transition-colors duration-300',
                      i < questionNo - 1 ? 'bg-primary' : i === questionNo - 1 ? 'bg-foreground' : 'bg-muted',
                    )}
                  />
                ))}
              </span>
            )}
          </div>
        )}

        <span
          className={cn(
            'ml-auto flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-mono tabular-nums transition-colors duration-300',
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
      </header>
      <p className="sr-only" aria-live="polite">
        {timeRemaining === 60 ? 'One minute remaining' : timeRemaining === 30 ? '30 seconds remaining' : ''}
      </p>

      <main className="flex-1 grid gap-4 p-4 min-h-0 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* Stage: the interviewer, the question it is asking, and your answer */}
        <section aria-label="Interviewer" className="flex min-h-[80vh] flex-col items-center overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--highlight)] lg:min-h-0">
          <div className="flex w-full flex-1 min-h-0 flex-col items-center justify-center px-6 pt-6">
            <AiOrb state={orbState} getLevel={orbLevel} className={cn('aspect-square', coding ? 'w-[min(8rem,30vw,14vh)]' : 'w-[min(24rem,78vw,44vh)]')} />
            <p className="flex items-center gap-2 rounded-full border border-border bg-background/50 px-3 py-1 text-xs text-muted-foreground" aria-live="polite">
              {orbState === 'thinking' ? (
                <Dots />
              ) : (
                <span
                  aria-hidden
                  className={cn(
                    'size-1.5 rounded-full',
                    orbState === 'listening' ? 'bg-success animate-pulse motion-reduce:animate-none' : orbState === 'speaking' ? 'bg-foreground' : 'bg-muted-foreground',
                  )}
                />
              )}
              {orbState === 'speaking'
                ? 'Interviewer is speaking'
                : orbState === 'thinking'
                  ? 'Thinking…'
                  : phase === 'confirm_end'
                    ? 'Waiting for your decision'
                    : orbState === 'listening'
                      ? 'Listening to you'
                      : 'Type your answer'}
            </p>
            {lastQuestion && (
              <div className="mt-6 max-w-2xl text-center">
                {lastQuestion.phase === 'follow_up' && <p className="mb-2 text-xs text-muted-foreground">Follow-up</p>}
                {/* Keyed on the text, so each new question eases in like a caption */}
                <p
                  key={lastQuestion.text}
                  className="text-balance text-xl font-medium leading-snug text-foreground animate-in fade-in slide-in-from-bottom-1 duration-300 motion-reduce:animate-none sm:text-2xl"
                >
                  {lastQuestion.text}
                </p>
              </div>
            )}

            {/* Call bar: the controls of a voice call, in one place */}
            <div role="toolbar" aria-label="Interview controls" className="mt-5 flex items-center gap-1 rounded-full border border-border bg-background/70 p-1 shadow-[var(--highlight)]">
              {voiceSupported && !voiceOff && !coding && (
                <Button
                  variant="ghost"
                  size="sm"
                  className={cn('rounded-full', muted && 'text-destructive')}
                  onClick={toggleMute}
                  aria-pressed={!muted}
                >
                  {muted ? <MicOff className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}
                  {/* One stable name; aria-pressed carries on or off */}
                  <span className="sr-only sm:not-sr-only">Mic</span>
                </Button>
              )}
              {lastQuestion && (
                <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" onClick={replay} aria-label="Replay question">
                  <Volume2 className={cn('h-4 w-4', aiSpeaking && 'text-link')} aria-hidden />
                  <span className="hidden sm:inline">Replay</span>
                </Button>
              )}
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="sm" className="rounded-full text-muted-foreground" aria-label="Camera and microphone settings">
                    <Settings className="h-4 w-4" aria-hidden />
                  </Button>
                </PopoverTrigger>
                <PopoverContent align="center" className="w-72">
                  <DevicePicker devices={devices} inUse={inUse} onPick={switchDevice} />
                </PopoverContent>
              </Popover>
              {/* An in-page dialog: a native confirm() blurs the window, which the
                  integrity checks would log against the candidate. */}
              <Button size="sm" className="rounded-full bg-foreground text-background hover:bg-foreground/90" onClick={() => setConfirmingEnd(true)}>
                <PhoneOff className="h-4 w-4" aria-hidden /> End
              </Button>
            </div>
          </div>

          <div className="w-full max-w-2xl space-y-2 p-4 sm:p-6">
            {phase === 'confirm_end' && (
              <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="End the interview?">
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
            <Textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault()
                  submit()
                }
              }}
              placeholder={coding ? 'Write your code here…' : voiceSupported ? 'Speak your answer, or type it here…' : 'Type your answer…'}
              aria-label={coding ? 'Your code' : 'Your answer'}
              rows={coding ? 12 : 2}
              spellCheck={!coding}
              className={cn(coding && 'font-mono text-sm')}
              disabled={sending || aiSpeaking || phase === 'confirm_end'}
            />
            <div className="flex items-center gap-2">
              <p className="min-w-0 text-xs leading-snug text-muted-foreground">
                {coding
                  ? 'Type your code and press Ctrl+Enter. It is read, not run.'
                  : !voiceSupported || voiceOff
                  ? 'Voice is unavailable here. Type and press Ctrl+Enter.'
                  : muted
                    ? 'Listening is paused. Type your answer, or turn the mic back on.'
                  : orbState === 'speaking'
                    ? 'You can answer when the question finishes.'
                    : phase === 'confirm_end'
                      ? 'Say yes or no, or use the buttons.'
                      : 'Speak naturally. Your answer sends after a 4-second pause.'}
              </p>
              {listening === 'hearing' && (
                <Button variant="outline" size="sm" className="ml-auto shrink-0" onClick={finishSegment}>
                  I&apos;m done
                </Button>
              )}
              <Button className={cn('shrink-0', listening !== 'hearing' && 'ml-auto')} size="sm" onClick={submit} disabled={!draft.trim() || sending || aiSpeaking || phase === 'confirm_end'}>
                <Send className="h-4 w-4" aria-hidden /> Send
                <kbd className="ml-1 hidden rounded border border-primary-foreground/30 px-1 font-mono text-2xs opacity-80 md:inline">Ctrl ↵</kbd>
              </Button>
            </div>
          </div>
        </section>

        {/* Side: you on camera, and the full transcript */}
        <aside className="flex flex-col gap-4 min-h-0">
          <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-2xl border border-border bg-muted">
            <video ref={videoRef} autoPlay playsInline muted className="h-full w-full object-cover -scale-x-100" />
            <span className="absolute top-3 left-3 flex items-center gap-1.5 rounded-full bg-background/80 px-2.5 py-1 text-xs font-semibold backdrop-blur">
              <span className="h-2 w-2 rounded-full bg-destructive" aria-hidden /> Live
            </span>
            <div
              role="meter"
              aria-label="Microphone level"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={0}
              className="absolute bottom-3 left-3 right-3 h-1.5 rounded-full bg-background/60 overflow-hidden"
            >
              <div ref={meterRef} className="h-full bg-success transition-[width] duration-75" style={{ width: 0 }} />
            </div>
          </div>
          <p className="flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5"><Video className="h-3.5 w-3.5" aria-hidden /> Random camera photos</span>
            <span className="flex items-center gap-1.5"><MonitorUp className="h-3.5 w-3.5" aria-hidden /> Random screenshots</span>
          </p>

          <section className="flex min-h-[18rem] flex-1 flex-col rounded-2xl border border-border bg-card shadow-[var(--highlight)] lg:min-h-0">
            <h2 className="border-b border-border px-4 py-3 text-sm font-medium">Transcript</h2>
            <ol className="flex-1 overflow-y-auto space-y-3 px-4 py-4 text-sm" aria-label="Conversation transcript" aria-live="polite">
              {messages.map((m, i) => (
                <li key={i} className={cn('flex animate-in fade-in slide-in-from-bottom-1 duration-200 motion-reduce:animate-none', m.role === 'user' && 'justify-end')}>
                  <div
                    className={cn(
                      'max-w-[90%] rounded-2xl px-3.5 py-2.5 leading-relaxed',
                      m.role === 'ai' ? 'border border-border bg-secondary rounded-tl-md' : 'bg-primary text-primary-foreground rounded-tr-md',
                    )}
                  >
                    <span className={cn('block text-2xs font-semibold mb-1', m.role === 'ai' ? 'text-muted-foreground' : 'opacity-80')}>
                      {m.role === 'ai' ? (m.phase === 'follow_up' ? 'Interviewer · Follow-up' : 'Interviewer') : 'You'}
                    </span>
                    <span className="whitespace-pre-wrap break-words">{m.text}</span>
                  </div>
                </li>
              ))}
              {listening === 'transcribing' && (
                <li className="flex justify-end">
                  <div className="flex items-center gap-2 rounded-2xl rounded-tr-md bg-primary/12 px-3.5 py-2.5 text-muted-foreground">
                    <Dots /> Writing down your answer…
                  </div>
                </li>
              )}
              <li ref={chatEnd} aria-hidden />
            </ol>
          </section>
        </aside>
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
              <StatusIcon icon={AlertCircle} tone="error" />
              <h2 id="blocked-title" className="text-xl font-semibold tracking-tight">Interview paused</h2>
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
}: {
  devices: MediaDeviceInfo[]
  /** The device ids the current stream uses. */
  inUse: { video?: string; audio?: string }
  onPick: (kind: 'videoinput' | 'audioinput', deviceId: string) => void
}) {
  const kinds = [
    { kind: 'videoinput' as const, track: 'video' as const, label: 'Camera' },
    { kind: 'audioinput' as const, track: 'audio' as const, label: 'Microphone' },
  ]
  return (
    <div className="space-y-3">
      {kinds.map(({ kind, track, label }) => {
        const list = devices.filter((d) => d.kind === kind && d.deviceId)
        if (!list.length) return null
        const current = inUse[track]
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
