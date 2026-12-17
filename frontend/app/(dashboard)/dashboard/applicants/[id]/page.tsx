'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  CheckSquare,
  Download,
  Github,
  Globe,
  Linkedin,
  Mail,
  Play,
  Send,
  Trash2,
  XSquare,
} from '@/components/icons'
import { toast } from 'sonner'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { HoldButton } from '@/components/ui/hold-button'
import { InterviewTimeline } from '@/components/dashboard/interview-timeline'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Separator } from '@/components/ui/separator'
import { Spinner } from '@/components/ui/spinner'
import { api, ApplicantResponse, type TranscriptEntry } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { cn, safeExternalUrl, errMsg } from '@/lib/utils'

const STATUS_LABEL: Record<string, string> = {
  applied: 'Applied',
  task_sent: 'Task sent',
  submitted: 'Submitted',
  interview_sent: 'Interview sent',
  interviewed: 'Interviewed',
  selected: 'Selected',
  rejected: 'Rejected',
}

/** Decisions are terminal — the API rejects a second one. */
const DECIDED = new Set(['selected', 'rejected'])

const FLAG_LABELS: Record<string, string> = {
  tab_hidden: 'Left the interview tab',
  window_blur: 'Switched to another window',
  fullscreen_exit: 'Left full screen',
  multiple_screens: 'Second screen connected',
  screen_share_stopped: 'Stopped screen sharing',
  camera_off: 'Camera turned off',
  mic_off: 'Microphone turned off',
  no_face: 'No face in view',
  multiple_faces: 'More than one person in view',
  phone_detected: 'Phone visible in camera',
  paste_detected: 'Pasted text into an answer (possible copying)',
}

function ScoreBar({ label, value, unit, reason }: { label: string; value: number; unit: string; reason?: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between mb-1.5">
        <span className="text-sm text-muted-foreground">{label}</span>
        <span className="text-sm font-semibold tabular-nums">{value}{unit}</span>
      </div>
      <div className="h-1.5 rounded-full bg-muted overflow-hidden">
        <div
          className="h-full rounded-full bg-primary transition-[width] duration-500"
          style={{ width: `${Math.min(Math.max(value, 0), 100)}%` }}
        />
      </div>
      {reason && <p className="mt-1.5 text-xs text-muted-foreground">{reason}</p>}
    </div>
  )
}

export default function ApplicantProfilePage() {
  const router = useRouter()
  const id = useParams().id as string
  const { can } = useAuth()

  const [applicant, setApplicant] = useState<ApplicantResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [deciding, setDeciding] = useState(false)
  const [inviting, setInviting] = useState(false)
  const [recordingUrl, setRecordingUrl] = useState('')
  const videoRef = useRef<HTMLVideoElement>(null)
  // The recording starts with the interview, so elapsed time maps onto it closely.
  const seekRecording = (seconds: number) => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = seconds
    v.scrollIntoView({ behavior: 'smooth', block: 'center' })
    void v.play().catch(() => {})
  }
  const [snapshots, setSnapshots] = useState<
    Array<{ kind: 'camera' | 'screen'; at: string; faces: number | null; phones: number | null; url: string }> | null
  >(null)
  const [loadingSnapshots, setLoadingSnapshots] = useState(false)
  const [loadingRecording, setLoadingRecording] = useState(false)
  const [transcript, setTranscript] = useState<TranscriptEntry[] | null>(null)
  const [finishReason, setFinishReason] = useState('')
  // The transcript has a page of its own, so a long interview is not squeezed into a card.
  const [view, setView] = useState<'profile' | 'transcript'>('profile')
  const [openFlag, setOpenFlag] = useState<{ type: string; detail: string; at: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const found = await api.getApplicant(id)
      setApplicant(found)
      if (found.interview?.ended_at) {
        const detail = await api.getInterviewDetail(id).catch(() => null)
        setTranscript(detail?.transcript ?? null)
        setFinishReason(detail?.finish_reason ?? '')
      }
    } catch (err: unknown) {
      toast.error('Could not load this candidate', { description: errMsg(err) })
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/param change; setState runs after await
    load()
  }, [load])

  const decide = async (decision: 'selected' | 'rejected') => {
    setDeciding(true)
    try {
      await api.decideApplicant(id, decision)
      toast.success(
        decision === 'selected' ? 'Candidate selected' : 'Candidate rejected',
        { description: 'They have been emailed the outcome.' },
      )
      await load()
    } catch (err: unknown) {
      toast.error('Could not record the decision', { description: errMsg(err) })
    } finally {
      setDeciding(false)
    }
  }

  const invite = async () => {
    setInviting(true)
    try {
      setApplicant(await api.inviteToInterview(id))
      toast.success('Invited to interview', {
        description: 'They have been emailed their interview link.',
      })
    } catch (err: unknown) {
      toast.error('Could not send the invitation', { description: errMsg(err) })
    } finally {
      setInviting(false)
    }
  }

  /**
   * Swap the stored object key for a signed URL and play it inline.
   *
   * Loaded on click, not on mount: the link expires in minutes, so one minted
   * at page load would be dead by the time a recruiter finished reading the
   * transcript and scores above it.
   */
  // Signed links expire in minutes, so these load on click too.
  const showFlagImage = (event: { type: string; detail: string; at: string }) => {
    setOpenFlag(event)
    if (!snapshots) void loadSnapshots()
  }

  const loadSnapshots = async () => {
    setLoadingSnapshots(true)
    try {
      setSnapshots((await api.getInterviewSnapshots(id)).snapshots)
    } catch (err: unknown) {
      toast.error('Could not load the snapshots', { description: errMsg(err) })
    } finally {
      setLoadingSnapshots(false)
    }
  }

  const loadRecording = async () => {
    setLoadingRecording(true)
    try {
      const { url } = await api.getRecordingFileLink(id)
      setRecordingUrl(url)
    } catch (err: unknown) {
      toast.error('Could not load the recording', { description: errMsg(err) })
    } finally {
      setLoadingRecording(false)
    }
  }

  const openSubmission = async () => {
    try {
      // The link is minted per request and expires in minutes, so it is
      // fetched on click rather than rendered into the page.
      const { url } = await api.getSubmissionFileLink(id)
      window.open(url, '_blank', 'noopener')
    } catch (err: unknown) {
      toast.error('Could not open the file', { description: errMsg(err) })
    }
  }

  const openResume = async () => {
    try {
      const { url } = await api.getResumeFileLink(id)
      window.open(url, '_blank', 'noopener')
    } catch (err: unknown) {
      toast.error('Could not open the résumé', { description: errMsg(err) })
    }
  }

  const resend = async (type: 'applied' | 'task' | 'interview' | 'result') => {
    try {
      await api.resendEmail(id, type)
      toast.success(`${type} email re-sent`)
    } catch (err: unknown) {
      toast.error('Could not resend', { description: errMsg(err) })
    }
  }

  const remove = async () => {
    try {
      await api.deleteApplicant(id)
      toast.success('Candidate erased')
      router.push('/dashboard/drives')
    } catch (err: unknown) {
      toast.error('Could not delete', { description: errMsg(err) })
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-32 gap-4">
        <Spinner className="h-8 w-8 text-link" />
        <p className="text-muted-foreground">Loading candidate…</p>
      </div>
    )
  }

  if (!applicant) return null

  const interview = applicant.interview
  const resume = applicant.resume
  const decided = DECIDED.has(applicant.status)

  // The photos taken when a flag fired: the nearest camera and screen shot within 20 seconds.
  const flagTime = openFlag ? Date.parse(openFlag.at) : NaN
  const flagShots = (['camera', 'screen'] as const).flatMap((kind) => {
    const near = (snapshots ?? [])
      .filter((x) => x.kind === kind && Math.abs(Date.parse(x.at) - flagTime) <= 20_000)
      .sort((x, y) => Math.abs(Date.parse(x.at) - flagTime) - Math.abs(Date.parse(y.at) - flagTime))[0]
    return near ? [near] : []
  })
  const flagDialog = (
    <Dialog open={!!openFlag} onOpenChange={(open) => !open && setOpenFlag(null)}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle className="text-rose">
            {openFlag ? (FLAG_LABELS[openFlag.type] ?? openFlag.type) : ''}
          </DialogTitle>
        </DialogHeader>
        {loadingSnapshots || !snapshots ? (
          <div className="flex justify-center py-10"><Spinner className="h-5 w-5" /></div>
        ) : flagShots.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {flagShots.map((snap) => (
              <figure key={snap.url} className="space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL */}
                <img src={snap.url} alt={`${snap.kind} photo at ${new Date(snap.at).toLocaleTimeString()}`} className="w-full rounded-md border bg-muted" />
                <figcaption className="text-xs text-muted-foreground">
                  {snap.kind === 'camera' ? 'Camera' : 'Screen'} · {new Date(snap.at).toLocaleTimeString()}
                </figcaption>
              </figure>
            ))}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No photo was stored near this flag.</p>
        )}
      </DialogContent>
    </Dialog>
  )

  if (view === 'transcript' && transcript && interview) {
    return (
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button variant="ghost" size="sm" onClick={() => setView('profile')} className="-ml-2 text-muted-foreground">
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to {applicant.name}
          </Button>
          <h1 className="text-xl font-semibold tracking-tight">{applicant.name} · Interview transcript</h1>
        </div>
        <Card>
          <CardContent className="space-y-6 pt-6">
            {finishReason && (
              <p className="text-xs text-muted-foreground">
                Why the questions stopped: {finishReason} This is not a hiring decision.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Questions, answers and integrity flags in the order they happened. Each flag can have an innocent
              cause; it is a signal for you to review, never a fail. Click &quot;View image&quot; on a flag to see the photo.
              {recordingUrl && ' Click a time to play the recording from there.'}
            </p>
            <InterviewTimeline
              transcript={transcript}
              events={interview.proctor_events ?? []}
              startedAt={interview.started_at}
              labels={FLAG_LABELS}
              onSeek={recordingUrl ? seekRecording : undefined}
              onFlagClick={showFlagImage}
            />
            {transcript.some((t) => t.round === 'closing') && (
              <div className="space-y-2">
                <h3 className="text-sm font-medium">Candidate&apos;s questions and comments</h3>
                <p className="text-xs text-muted-foreground">
                  Noted at the end of the interview and not scored. The interviewer did not answer them; please follow up.
                </p>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {transcript.filter((t) => t.round === 'closing').map((t, i) => (
                    <li key={i} className="whitespace-pre-wrap">{t.answer}</li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
        {flagDialog}
      </motion.div>
    )
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      {flagDialog}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => router.back()}
        className="-ml-2 text-muted-foreground"
      >
        <ArrowLeft className="mr-2 h-4 w-4" />
        Back
      </Button>

      {/* Identity */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="min-w-0 break-words [overflow-wrap:anywhere] text-3xl font-semibold tracking-tight">{applicant.name}</h1>
          <p className="text-muted-foreground mt-1 [overflow-wrap:anywhere]">{applicant.email}</p>
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <Badge variant={decided ? 'default' : 'secondary'}>
              {STATUS_LABEL[applicant.status] ?? applicant.status}
            </Badge>
            {applicant.reg_no && (
              <span className="text-xs text-muted-foreground">{applicant.reg_no}</span>
            )}
          </div>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="shrink-0" disabled={!can('admin')}>
              <Mail className="mr-2 h-4 w-4" />
              Resend email
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => resend('applied')}>
              Application received
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => resend('task')}>Task</DropdownMenuItem>
            <DropdownMenuItem onClick={() => resend('interview')}>
              Interview invitation
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => resend('result')} disabled={!decided}>
              Result
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {/* Evidence */}
        <div className="md:col-span-2 space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Profile</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-muted-foreground">Primary domain</p>
                  <p className="font-medium">{applicant.primary_domain || '—'}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Applied</p>
                  <p className="font-medium">
                    {new Date(applicant.applied_at).toLocaleDateString()}
                  </p>
                </div>
              </div>

              {applicant.skills?.length > 0 && (
                <div>
                  <p className="text-sm text-muted-foreground mb-2">Skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {applicant.skills.map((skill) => (
                      <Badge key={skill} variant="secondary" className="font-normal">
                        {skill}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}

              {/* Profiles the candidate chose to share */}
              {([
                [applicant.github_url, Github],
                [applicant.linkedin_url, Linkedin],
                [applicant.website_url, Globe],
              ] as const).map(([url, Icon]) =>
                safeExternalUrl(url) ? (
                  <a
                    key={url}
                    href={safeExternalUrl(url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-2 text-sm text-link hover:underline"
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{url!.replace(/^https?:\/\//, '')}</span>
                  </a>
                ) : null,
              )}
            </CardContent>
          </Card>

          {resume?.status && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
                <CardTitle className="text-base">Résumé</CardTitle>
                {resume.has_file && (
                  <Button variant="outline" size="sm" onClick={openResume}>
                    <Download className="mr-2 h-4 w-4" />
                    Open résumé
                  </Button>
                )}
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                {resume.status === 'queued' && (
                  <p className="text-muted-foreground">Reading the résumé. Check back in a minute.</p>
                )}
                {resume.status === 'failed' && (
                  <p className="text-muted-foreground">
                    The AI could not read this résumé. Open the file to review it yourself.
                  </p>
                )}
                {resume.note && (
                  <p className="rounded-md border border-amber/40 bg-amber/5 p-3">{resume.note}</p>
                )}
                {resume.ats && (
                  <div>
                    <p className="text-muted-foreground">ATS match — advice only, not a ranking</p>
                    <p className="text-2xl font-semibold">{resume.ats.score}/100</p>
                    {resume.ats.reason && <p className="text-muted-foreground mt-1">{resume.ats.reason}</p>}
                    <Chips label="Found" words={resume.ats.matched} />
                    <Chips label="Missing" words={resume.ats.missing} variant="outline" />
                  </div>
                )}
                {resume.parsed && (
                  <>
                    {resume.parsed.roles.length > 0 && (
                      <div>
                        <p className="text-muted-foreground">Experience ({resume.parsed.total_years} years in total)</p>
                        <ul className="mt-1 list-disc pl-5">
                          {resume.parsed.roles.map((r, i) => <li key={i}>{r.title} · {r.years} y</li>)}
                        </ul>
                      </div>
                    )}
                    <Chips label="Skills" words={resume.parsed.skills} />
                    {resume.parsed.projects.length > 0 && (
                      <div>
                        <p className="text-muted-foreground">Projects</p>
                        <ul className="mt-1 space-y-1">
                          {resume.parsed.projects.map((pr, i) => (
                            <li key={i}>
                              <span className="font-medium">{pr.name}</span>
                              {pr.one_line && <> — {pr.one_line}</>}
                              {pr.tech.length > 0 && <span className="text-muted-foreground"> ({pr.tech.join(', ')})</span>}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Submission</CardTitle>
            </CardHeader>
            <CardContent>
              {applicant.submission ? (
                <div className="space-y-3">
                  {applicant.submission.description && (
                    <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                      {applicant.submission.description}
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    {applicant.submission.file_url && (
                      <Button variant="outline" size="sm" onClick={openSubmission}>
                        <Download className="mr-2 h-4 w-4" />
                        Open file
                      </Button>
                    )}
                    {safeExternalUrl(applicant.submission.github_url) && (
                      <Button variant="outline" size="sm" asChild>
                        <a
                          href={safeExternalUrl(applicant.submission.github_url)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <Github className="mr-2 h-4 w-4" />
                          Repository
                        </a>
                      </Button>
                    )}
                  </div>
                  {applicant.screening?.reason && (() => {
                    // Older records have no "ran" flag; their reason says it did not run.
                    const ran = applicant.screening.ran ?? !applicant.screening.reason.startsWith('AI check unavailable')
                    // Only claim an auto-invite the API recorded; older records cannot say, so they never claim it.
                    const autoInvited = applicant.screening.auto_invited === true
                    return (
                      <div
                        className={cn(
                          'rounded-xl border p-3 text-sm',
                          !ran ? 'well' : applicant.screening.fit ? 'border-success/30 bg-success/10' : 'border-border',
                        )}
                      >
                        <p className="font-medium">
                          {!ran
                            ? 'AI check did not run. Review this submission yourself.'
                            : applicant.screening.fit
                              ? autoInvited
                                ? 'AI check: good fit. Interview sent automatically.'
                                : applicant.status === 'submitted'
                                  ? 'AI check: good fit. Invite them when you are ready.'
                                  : 'AI check: good fit.'
                              : 'AI check: needs your review. Not rejected.'}
                        </p>
                        <p className="text-muted-foreground mt-1">
                          {ran ? applicant.screening.reason : 'No AI model was available when this was submitted, so nothing was judged.'}
                        </p>
                      </div>
                    )
                  })()}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Nothing submitted yet.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Interview</CardTitle>
            </CardHeader>
            <CardContent>
              {interview?.ended_at ? (
                <div className="space-y-5">
                  <div className="flex items-baseline gap-3">
                    <span className="text-4xl font-bold tabular-nums">
                      {interview.total_score}%
                    </span>
                    <span className="text-muted-foreground">
                      {interview.score_source === 'ai'
                        ? 'AI score: advice only, you decide'
                        : 'of questions answered (not a quality score)'}
                    </span>
                  </div>

                  <div className="space-y-3">
                    {(
                      [
                        ['intro', 'Introduction', interview.score_intro],
                        ['project', 'Project', interview.score_project],
                        ['domain', 'Domain', interview.score_domain],
                      ] as const
                    ).map(([key, label, value]) => (
                      <ScoreBar
                        key={key}
                        label={label}
                        value={value}
                        unit={interview.score_source === 'ai' ? '/100' : '% answered'}
                        reason={interview.ai_feedback?.[key]?.reason}
                      />
                    ))}
                  </div>

                  <Separator />
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-sm font-medium">Integrity flags</h3>
                      {transcript && (
                        <Button variant="outline" size="sm" onClick={() => setView('transcript')}>
                          Open the full transcript
                        </Button>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Signals for you to review. Each can have an innocent cause. Click a flag to see the photo taken then.
                    </p>
                    <InterviewTimeline
                      transcript={[]}
                      events={interview.proctor_events ?? []}
                      startedAt={interview.started_at}
                      labels={FLAG_LABELS}
                      onFlagClick={showFlagImage}
                    />
                  </div>

                  <Separator />

                  <div className="space-y-3">
                    <h3 className="text-sm font-medium">
                      Snapshots{interview.snapshot_count ? ` (${interview.snapshot_count})` : ''}
                    </h3>
                    {!interview.snapshot_count ? (
                      <p className="text-sm text-muted-foreground">No snapshots were taken.</p>
                    ) : snapshots ? (
                      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {snapshots.map((snap) => {
                          const flagged = snap.kind === 'camera' && ((snap.faces !== null && snap.faces !== 1) || !!snap.phones)
                          return (
                            <li key={snap.url} className={cn('rounded-md border overflow-hidden', flagged && 'border-2 border-rose')}>
                              <a href={snap.url} target="_blank" rel="noreferrer">
                                {/* eslint-disable-next-line @next/next/no-img-element -- signed, short-lived URL */}
                                <img src={snap.url} alt={`${snap.kind} snapshot at ${new Date(snap.at).toLocaleTimeString()}`} className="aspect-video w-full object-cover bg-muted" />
                              </a>
                              <p className={cn('px-2 py-1 text-xs', flagged ? 'font-medium text-rose' : 'text-muted-foreground')}>
                                {snap.kind === 'camera' ? 'Camera' : 'Screen'} · {new Date(snap.at).toLocaleTimeString()}
                                {snap.kind === 'camera' && snap.faces !== null && ` · ${snap.faces} face${snap.faces === 1 ? '' : 's'}`}
                                {!!snap.phones && ' · phone'}
                              </p>
                            </li>
                          )
                        })}
                      </ul>
                    ) : (
                      <Button variant="outline" size="sm" onClick={loadSnapshots} disabled={loadingSnapshots}>
                        {loadingSnapshots && <Spinner className="mr-2 h-4 w-4" />}
                        Load snapshots
                      </Button>
                    )}
                  </div>

                  <Separator />

                  <div className="space-y-3">
                    <h3 className="text-sm font-medium">Recording</h3>

                    {!interview.recording_url ? (
                      <p className="text-sm text-muted-foreground">
                        No continuous video: this interview uses random snapshots instead.
                      </p>
                    ) : recordingUrl ? (
                      <video
                        ref={videoRef}
                        src={recordingUrl}
                        controls
                        preload="metadata"
                        className="w-full rounded-lg border bg-black"
                      >
                        Your browser cannot play this recording.
                      </video>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={loadRecording}
                        disabled={loadingRecording}
                      >
                        {loadingRecording ? (
                          <Spinner className="mr-2 h-4 w-4" />
                        ) : (
                          <Play className="mr-2 h-4 w-4" />
                        )}
                        Load recording
                      </Button>
                    )}

                  </div>
                </div>
              ) : interview ? (
                <p className="text-sm text-muted-foreground">
                  Invited, but the interview has not been completed yet.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  No interview has been scheduled.
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Decision */}
        <div>
          <Card className="md:sticky md:top-6">
            <CardHeader>
              <CardTitle className="text-base">Decision</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {decided ? (
                <>
                  <div
                    className={`rounded-lg border p-3 text-sm font-medium ${
                      applicant.status === 'selected'
                        ? 'border-emerald/30 bg-emerald/10 text-emerald'
                        : 'border-border bg-muted text-muted-foreground'
                    }`}
                  >
                    {applicant.status === 'selected'
                      ? 'Selected — the candidate has been told.'
                      : 'Rejected — the candidate has been told.'}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    A decision is final. Re-send the result email from the menu
                    above if it needs to go out again.
                  </p>
                </>
              ) : (
                <>
                  {applicant.status === 'submitted' && can('admin') && (
                    <>
                      <p className="text-sm text-muted-foreground">
                        Their work is in. Invite them to the interview if it
                        is worth taking further — or decide now without one.
                      </p>
                      <Button onClick={invite} disabled={inviting} className="w-full">
                        {inviting ? (
                          <Spinner className="mr-2 h-4 w-4" />
                        ) : (
                          <Send className="mr-2 h-4 w-4" />
                        )}
                        Invite to interview
                      </Button>
                      <Separator />
                    </>
                  )}
                  <p className="text-sm text-muted-foreground">
                    {can('admin')
                      ? 'Review the evidence, then decide. The candidate is emailed the outcome immediately, and the decision cannot be undone.'
                      : 'This candidate has not been decided on yet. Deciding requires the admin role — ask an admin or the owner.'}
                  </p>
                  {can('admin') && (
                    <div className="flex flex-col gap-2">
                      <Button
                        variant={applicant.status === 'submitted' ? 'outline' : 'default'}
                        onClick={() => decide('selected')}
                        disabled={deciding}
                        className="w-full"
                      >
                        <CheckSquare className="mr-2 h-4 w-4" />
                        Select candidate
                      </Button>
                      <Button
                        variant="outline"
                        onClick={() => decide('rejected')}
                        disabled={deciding}
                        className="w-full"
                      >
                        <XSquare className="mr-2 h-4 w-4" />
                        Reject
                      </Button>
                    </div>
                  )}
                </>
              )}

              {can('owner') && (
                <>
                  <Separator />

                  <HoldButton
                    variant="ghost"
                    size="sm"
                    onConfirm={remove}
                    className="w-full text-destructive hover:text-destructive hover:bg-destructive/10"
                  >
                    <Trash2 className="h-4 w-4" />
                    Hold to erase candidate data
                  </HoldButton>
                  <p className="text-xs text-muted-foreground">
                    Erases their submission, interview and transcript. This cannot be undone.
                  </p>
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </motion.div>
  )
}

function Chips({ label, words, variant = 'secondary' }: {
  label: string
  words: string[]
  variant?: 'secondary' | 'outline'
}) {
  if (!words.length) return null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span className="text-muted-foreground">{label}:</span>
      {words.map((w, i) => (
        <Badge key={`${w}-${i}`} variant={variant} className="font-normal">{w}</Badge>
      ))}
    </div>
  )
}
