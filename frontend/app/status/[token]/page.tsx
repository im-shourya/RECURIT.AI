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

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-4">
        <Spinner className="h-8 w-8 text-link" />
        <p className="text-muted-foreground">Looking up your application…</p>
      </div>
    )
  }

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

        <Card className="border-border/50">
          <CardContent className="p-6 space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">Progress</h2>
              <Badge variant="secondary" role="status" aria-live="polite">
                {statusLabel(view.status)}
              </Badge>
            </div>

            <ol className="space-y-0">
              {STEPS.map((step, index) => {
                const done = index <= current
                const active = index === current + 1 && !decided

                return (
                  <li key={step.key} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs',
                          done && 'border-emerald bg-emerald text-success-foreground',
                          active && 'border-primary text-link',
                          !done && !active && 'border-border text-muted-foreground',
                        )}
                      >
                        {done ? <Check className="h-3.5 w-3.5" /> : index + 1}
                      </span>
                      {index < STEPS.length - 1 && (
                        <span
                          className={cn(
                            'w-px flex-1 min-h-[28px]',
                            done ? 'bg-emerald' : 'bg-border',
                          )}
                        />
                      )}
                    </div>
                    <div className="pb-6">
                      <p
                        className={cn(
                          'text-sm',
                          done || active ? 'font-medium' : 'text-muted-foreground',
                        )}
                      >
                        {step.label}
                      </p>
                      {active && (
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Under review
                        </p>
                      )}
                    </div>
                  </li>
                )
              })}
            </ol>
          </CardContent>
        </Card>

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
