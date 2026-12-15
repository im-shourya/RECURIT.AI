'use client'

import { use, useEffect, useState } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import {
  AlertCircle,
  ArrowRight,
  Check,
  Clock,
  XCircle,
} from '@/components/icons'

import { statusLabel } from '@/components/ui/status-badge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { LoadingScreen, StatusScreen } from '@/components/status-screen'
import { Card, CardContent } from '@/components/ui/card'
import { Spinner } from '@/components/ui/spinner'
import { Textarea } from '@/components/ui/textarea'
import { toast } from 'sonner'
import { api, type ApplicantStatusView } from '@/lib/api'
import { cn } from '@/lib/utils'

/**
 * The candidate's journey, in order.
 *
 * `status` is a single value, so progress is derived by finding where that
 * value sits in this list — everything before it is done, everything after is
 * still ahead.
 */
const STEPS = [
  { key: 'applied', label: 'Application received' },
  { key: 'task_sent', label: 'Task assigned' },
  { key: 'submitted', label: 'Work submitted' },
  { key: 'interview_sent', label: 'Interview invitation sent' },
  { key: 'interviewed', label: 'Interview completed' },
] as const

const DECIDED = new Set(['selected', 'rejected'])

function stepIndex(status: string): number {
  // A decided application has been through every stage.
  if (DECIDED.has(status)) return STEPS.length
  const found = STEPS.findIndex((s) => s.key === status)
  return found === -1 ? 0 : found
}

export default function StatusPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params)

  const [view, setView] = useState<ApplicantStatusView | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api
      .getOwnStatus(token)
      .then(setView)
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'This link is not valid'),
      )
      .finally(() => setLoading(false))
  }, [token])

  if (loading) return <LoadingScreen label="Looking up your application…" />

  if (error || !view) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-border/50">
          <CardContent className="p-8 text-center">
            <div className="inline-flex h-16 w-16 items-center justify-center rounded-full bg-muted mb-5">
              <AlertCircle className="h-8 w-8 text-muted-foreground" />
            </div>
            <h1 className="text-xl font-semibold mb-2">We couldn&apos;t find that application</h1>
            <p className="text-muted-foreground text-sm mb-6">
              {error || 'This link is not valid.'} Check that you copied the whole
              link from your confirmation email.
            </p>
            <Button asChild variant="outline">
              <Link href="/">Go to homepage</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const current = stepIndex(view.status)
  const decided = view.decision !== null && DECIDED.has(view.decision ?? '')
  const selected = view.decision === 'selected'
  // A decided application has passed every stage; stepIndex already returns STEPS.length for decided statuses.
  const completed = decided ? STEPS.length : Math.min(current + 1, STEPS.length)

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/50 bg-card/50 backdrop-blur-sm">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link href="/" className="text-lg font-extrabold tracking-tight">
            RECRUIT<span className="text-link">.</span>AI
          </Link>
          {view.organisation_name && (
            <Badge variant="secondary" className="bg-primary/10 text-foreground border-primary/20">
              {view.organisation_name}
            </Badge>
          )}
        </div>
      </header>
      <main id="main-content" className="p-4 py-10 sm:py-16">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="mx-auto w-full max-w-lg space-y-6"
      >
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            Hello, {view.name.split(' ')[0]}
          </h1>
          <p className="text-muted-foreground mt-1">
            Your application to <strong>{view.drive_name}</strong>
            {view.organisation_name ? <> at <strong>{view.organisation_name}</strong></> : null}
          </p>
        </div>

        {/* Outcome, once there is one. Scores are deliberately not shown —
            those are the recruiter's evidence, not the candidate's. */}
        {decided && (
          <Card
            className={cn(
              'border',
              selected ? 'border-emerald/40 bg-emerald/5' : 'border-border bg-muted/40',
            )}
          >
            <CardContent className="flex items-start gap-3 p-5">
              {selected ? (
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald" />
              ) : (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
              )}
              <div>
                <p className="font-semibold">
                  {selected ? 'You have been selected' : 'Not moving forward this time'}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {selected
                    ? 'The team will be in touch with next steps by email.'
                    : 'Thank you for the time you put into this. The team has emailed you the outcome.'}
                </p>
              </div>
            </CardContent>
          </Card>
        )}

        <section aria-labelledby="progress-title" className="solid-panel space-y-6 p-6">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Progress</p>
            <h2 id="progress-title" className="mt-1.5 text-xl font-semibold tracking-tight">
              {completed} of {STEPS.length} stages complete
            </h2>
          </div>

          {/* Where things stand now, the tracker's headline */}
          <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-muted/40 px-4 py-3">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">{decided ? 'Outcome' : 'Up next'}</p>
              <p className="mt-0.5 truncate font-medium">
                {decided ? 'A decision has been made' : STEPS[current + 1]?.label ?? 'Waiting for a decision'}
              </p>
            </div>
            <span role="status" aria-live="polite" className="flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium">
              <span aria-hidden className={cn('size-1.5 rounded-full', decided ? 'bg-foreground' : 'bg-link')} />
              {statusLabel(view.status)}
            </span>
          </div>

          <div
            role="progressbar"
            aria-label="Application progress"
            aria-valuemin={0}
            aria-valuemax={STEPS.length}
            aria-valuenow={completed}
            className="h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-link transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${(completed / STEPS.length) * 100}%` }}
            />
          </div>

          <ol className="space-y-1">
            {STEPS.map((step, index) => {
              const done = index <= current
              const active = index === current + 1 && !decided
              return (
                <li
                  key={step.key}
                  aria-current={active ? 'step' : undefined}
                  className={cn('flex items-center gap-3 rounded-lg px-2 py-2.5', active && 'bg-muted/60')}
                >
                  <span
                    className={cn(
                      'flex size-5 shrink-0 items-center justify-center rounded-full border',
                      done && 'border-foreground bg-foreground text-background',
                      active && 'border-2 border-link',
                      !done && !active && 'border-border',
                    )}
                  >
                    {done && <Check className="size-3" aria-hidden />}
                    {active && <span aria-hidden className="size-1.5 rounded-full bg-link" />}
                  </span>
                  <span className={cn('text-sm', done || active ? 'font-medium' : 'text-muted-foreground')}>
                    {step.label}
                    <span className="sr-only">{done ? ' (done)' : active ? ' (in progress)' : ' (not started)'}</span>
                  </span>
                  {active && <span className="ml-auto text-xs text-muted-foreground">Under review</span>}
                </li>
              )
            })}
          </ol>
        </section>

        {/* The action the candidate can still take, if any. A GitHub drive
            takes the repository on the apply form, so it has nothing here. */}
        {view.task_type === 'task' && !view.has_submitted && !decided && (
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-3 p-5">
              <div>
                <p className="text-sm font-medium">You have work still to submit</p>
                {view.task_deadline && (
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Clock className="h-3.5 w-3.5" />
                    Due {new Date(view.task_deadline).toLocaleDateString()}
                  </p>
                )}
              </div>
              <Button asChild size="sm">
                <Link href={`/submit/${token}`}>
                  Submit now
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        )}

        <DataRights token={token} grievanceEmail={view.grievance_email} />

        <p className="text-center text-xs text-muted-foreground">
          Bookmark this page — it is the only link that shows your progress.
          Applied {new Date(view.applied_at).toLocaleDateString()}.
        </p>
      </motion.div>
      </main>
    </div>
  )
}


/** Access, correction and erasure of the candidate's own data (India DPDP Act). */
function DataRights({ token, grievanceEmail }: { token: string; grievanceEmail: string }) {
  const [busy, setBusy] = useState('')
  const [correction, setCorrection] = useState('')
  const [confirmErase, setConfirmErase] = useState(false)
  const [erased, setErased] = useState(false)

  const run = async (name: string, action: () => Promise<void>) => {
    setBusy(name)
    try {
      await action()
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy('')
    }
  }

  const download = () => run('export', async () => {
    const data = await api.exportOwnData(token)
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'my-application-data.json'
    a.click()
    URL.revokeObjectURL(url)
  })

  const sendCorrection = () => run('correction', async () => {
    await api.requestCorrection(token, correction)
    setCorrection('')
    toast.success('Sent to the organisation')
  })

  const erase = () => run('erase', async () => {
    await api.eraseOwnData(token)
    setErased(true)
  })

  if (erased) {
    return (
      <Card className="border-border/50">
        <CardContent className="p-6 text-sm" role="status">
          Your application and its data have been deleted. This link no longer works.
        </CardContent>
      </Card>
    )
  }

  return (
    <Card className="border-border/50">
      <CardContent className="space-y-5 p-6">
        <div>
          <h2 className="text-sm font-medium">Your data</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            You can get a copy of your data, ask for a correction, or delete your application.
            Questions or complaints: <a className="underline" href={`mailto:${grievanceEmail}`}>{grievanceEmail}</a>.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={download} disabled={busy !== ''}>
          {busy === 'export' ? <Spinner className="h-4 w-4" /> : 'Download my data'}
        </Button>

        <div className="space-y-2">
          <label htmlFor="correction" className="text-xs font-medium">Request a correction</label>
          <Textarea
            id="correction"
            value={correction}
            maxLength={2000}
            onChange={e => setCorrection(e.target.value)}
            placeholder="What is wrong, and what should it say?"
          />
          <Button size="sm" variant="outline" onClick={sendCorrection}
                  disabled={busy !== '' || correction.trim().length < 5}>
            {busy === 'correction' ? <Spinner className="h-4 w-4" /> : 'Send request'}
          </Button>
        </div>

        <div className="space-y-2 border-t border-border/50 pt-4">
          {!confirmErase ? (
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => setConfirmErase(true)}>
              Delete my data
            </Button>
          ) : (
            <div className="space-y-2" role="alert">
              <p className="text-xs">
                This withdraws your application and permanently deletes your data, including your
                résumé, submission and interview. It cannot be undone.
              </p>
              <div className="flex gap-2">
                <Button size="sm" variant="destructive" onClick={erase} disabled={busy !== ''}>
                  {busy === 'erase' ? <Spinner className="h-4 w-4" /> : 'Yes, delete everything'}
                </Button>
                <Button size="sm" variant="outline" onClick={() => setConfirmErase(false)}>Cancel</Button>
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
