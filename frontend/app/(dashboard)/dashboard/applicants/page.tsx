'use client'

import { Suspense, useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { motion } from 'framer-motion'
import { CheckSquare, Download, Flag, Search, XSquare } from '@/components/icons'
import { toast } from 'sonner'

import { StatusBadge } from '@/components/ui/status-badge'
import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { HoldButton } from '@/components/ui/hold-button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Spinner } from '@/components/ui/spinner'
import { api, ApplicantResponse } from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const PAGE_SIZE = 25

const STATUSES = [
  'applied',
  'task_sent',
  'submitted',
  'interview_sent',
  'interviewed',
  'selected',
  'rejected',
] as const

const LABEL: Record<string, string> = {
  applied: 'Applied',
  task_sent: 'Task sent',
  submitted: 'Submitted',
  interview_sent: 'Interview sent',
  interviewed: 'Interviewed',
  selected: 'Selected',
  rejected: 'Rejected',
}

const errMsg = (e: unknown) => (e instanceof Error ? e.message : undefined)

const DECIDED = new Set(['selected', 'rejected'])

export default function ApplicantsPage() {
  // useSearchParams needs a Suspense boundary to keep the route static.
  return (
    <Suspense fallback={<div className="h-48" aria-hidden />}>
      <ApplicantsContent />
    </Suspense>
  )
}

/** Phone or pasted-answer flags from the interview, for the red marker in the list. */
function redFlags(a: ApplicantResponse): string[] {
  const types = new Set((a.interview?.proctor_events ?? []).map((e) => e.type))
  return [types.has('phone_detected') && 'Phone', types.has('paste_detected') && 'Pasted'].filter(Boolean) as string[]
}

function ApplicantsContent() {
  const params = useSearchParams()
  const router = useRouter()
  const driveId = params.get('drive_id') ?? undefined
  const { can } = useAuth()

  const [applicants, setApplicants] = useState<ApplicantResponse[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [offset, setOffset] = useState(0)

  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  // ?status=submitted opens the list already filtered, e.g. from the overview.
  const [status, setStatus] = useState<string>(() => {
    const s = params.get('status')
    return s && (STATUSES as readonly string[]).includes(s) ? s : 'all'
  })
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [working, setWorking] = useState(false)

  // Debounced so a query does not fire on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search)
      setOffset(0)
    }, 300)
    return () => clearTimeout(timer)
  }, [search])

  const latest = useRef(0)

  const load = useCallback(async () => {
    // Drop responses that arrive after a newer request was started.
    const id = ++latest.current
    setLoading(true)
    try {
      const page = await api.listApplicants({
        drive_id: driveId,
        status: status === 'all' ? undefined : status,
        q: query || undefined,
        limit: PAGE_SIZE,
        offset,
      })
      if (id !== latest.current) return
      setApplicants(page.items)
      setTotal(page.total)
      // Selections refer to the previous page, so clear them on every load
      // rather than acting on rows that are no longer visible.
      setSelected(new Set())
    } catch (err: unknown) {
      if (id !== latest.current) return
      toast.error('Could not load applicants', { description: errMsg(err) })
    } finally {
      if (id === latest.current) setLoading(false)
    }
  }, [driveId, status, query, offset])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount/param change; setState runs after await
    load()
  }, [load])

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  // Only undecided rows can be acted on; the API rejects a second decision.
  const decidable = can('admin')
    ? applicants.filter((a) => !DECIDED.has(a.status))
    : []
  const selectedDecidable = decidable.filter((a) => selected.has(a.id))
  const allDecidableSelected =
    decidable.length > 0 && selectedDecidable.length === decidable.length

  const bulkDecide = async (decision: 'selected' | 'rejected') => {
    const ids = selectedDecidable.map((a) => a.id)
    if (!ids.length) return

    setWorking(true)
    try {
      const result = await api.bulkDecision(ids, decision)
      toast.success(`${result.updated} candidate(s) updated`, {
        description: result.skipped.length
          ? `${result.skipped.length} skipped — already decided.`
          : undefined,
      })
      await load()
    } catch (err: unknown) {
      toast.error('Bulk decision failed', { description: errMsg(err) })
    } finally {
      setWorking(false)
    }
  }

  const exportCsv = async () => {
    try {
      const blob = await api.exportApplicants({
        drive_id: driveId,
        status: status === 'all' ? undefined : status,
        q: query || undefined,
      })
      // The endpoint needs an Authorization header, so it is fetched as a blob
      // and handed to a temporary link rather than navigated to directly.
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `applicants-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
      toast.success('Export downloaded')
    } catch (err: unknown) {
      toast.error('Export failed', { description: errMsg(err) })
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      className="space-y-6"
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader title="Candidates" description={<>{loading ? 'Loading…' : `Showing ${applicants.length} of ${total}`}</>} />
        <Button variant="outline" onClick={exportCsv} disabled={!total}>
          <Download className="mr-2 h-4 w-4" />
          Export CSV
        </Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search name, email or registration number"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v)
            setOffset(0)
          }}
        >
          <SelectTrigger className="w-[190px]">
            <SelectValue placeholder="All statuses" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {selectedDecidable.length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/40 px-4 py-3"
        >
          <span className="text-sm font-medium">
            {selectedDecidable.length} selected
          </span>
          <span className="text-xs text-muted-foreground">
            Each candidate is emailed the outcome. This cannot be undone.
          </span>
          <div className="flex gap-2 ml-auto">
            <HoldButton size="sm" onConfirm={() => bulkDecide('selected')} disabled={working}>
              <CheckSquare className="h-4 w-4" />
              Hold to select all
            </HoldButton>
            <HoldButton size="sm" variant="outline" onConfirm={() => bulkDecide('rejected')} disabled={working}>
              <XSquare className="h-4 w-4" />
              Hold to reject all
            </HoldButton>
          </div>
        </motion.div>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <Spinner className="h-8 w-8 text-link" />
        </div>
      ) : applicants.length === 0 ? (
        <Card>
          <CardContent className="py-16 text-center">
            <p className="font-medium">No candidates found</p>
            <p className="text-sm text-muted-foreground mt-1">
              {query || status !== 'all'
                ? 'Try a different search or filter.'
                : 'They will appear here once people start applying.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="divide-y">
            <div className="flex items-center gap-3 px-4 py-2.5 bg-muted/40 text-xs font-medium text-muted-foreground">
              <Checkbox
                checked={allDecidableSelected}
                onCheckedChange={(checked) =>
                  setSelected(checked ? new Set(decidable.map((a) => a.id)) : new Set())
                }
                disabled={decidable.length === 0}
                aria-label="Select all undecided candidates"
              />
              <span className="flex-1">Candidate</span>
              <span className="w-28 hidden sm:block">Status</span>
              <span className="w-16 text-right hidden sm:block">AI score</span>
            </div>

            {applicants.map((a) => (
              <div
                key={a.id}
                onClick={() => router.push(`/dashboard/applicants/${a.id}`)}
                className="flex cursor-pointer items-center gap-3 px-4 py-3 hover:bg-muted/30"
              >
                <span onClick={(e) => e.stopPropagation()} className="flex">
                  <Checkbox
                    checked={selected.has(a.id)}
                    onCheckedChange={() => toggle(a.id)}
                    disabled={DECIDED.has(a.status) || !can('admin')}
                    aria-label={`Select ${a.name}`}
                  />
                </span>
                <Link href={`/dashboard/applicants/${a.id}`} className="flex-1 min-w-0">
                  <p className="font-medium truncate">{a.name}</p>
                  <p className="text-sm text-muted-foreground truncate">{a.email}</p>
                </Link>
                {redFlags(a).length > 0 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full border border-rose/40 bg-rose/10 px-2 py-0.5 text-xs font-medium text-rose"
                    title={redFlags(a).join(', ')}
                  >
                    <Flag className="h-3 w-3" aria-hidden /> {redFlags(a).join(' · ')}
                  </span>
                )}
                <StatusBadge status={a.status} className="w-28 hidden sm:flex" />
                <span className="w-16 text-right text-sm tabular-nums hidden sm:block">
                  {a.interview?.ended_at && a.interview.total_score != null ? `${a.interview.total_score}%` : '—'}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="sm"
            disabled={offset === 0 || loading}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            {offset + 1}–{Math.min(offset + PAGE_SIZE, total)} of {total}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={offset + PAGE_SIZE >= total || loading}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Next
          </Button>
        </div>
      )}
    </motion.div>
  )
}
