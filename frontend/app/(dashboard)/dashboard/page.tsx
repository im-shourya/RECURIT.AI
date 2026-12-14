'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { formatDistanceToNow } from 'date-fns'
import { Activity, ArrowRight, ArrowUpRight, Brain, FolderOpen, Lightbulb, Plus, TrendingUp, Users } from '@/components/icons'
import { GlassTabs } from '@/components/ui/liquid-glass'
import { HalftoneField } from '@/components/ui/halftone-field'

import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { StatCard } from '@/components/dashboard/stat-card'
import { ScoreGauge } from '@/components/dashboard/score-gauge'
import { DonutChart, TrendChart } from '@/components/dashboard/lazy-charts'
import { api, type AnalyticsResponse, type DriveResponse, type ApplicantResponse } from '@/lib/api'

// Brand shades only: early stages in light-to-deep cobalt, interviewed and
// selected in lime, waiting and rejected in greys.
const STATUS_COLORS: Record<string, string> = {
  Applied: 'var(--chart-5)',
  'Task Sent': 'var(--chart-3)',
  Submitted: 'var(--chart-1)',
  'Interview Sent': 'color-mix(in oklab, var(--primary) 60%, black)',
  Interviewed: 'var(--chart-4)',
  Selected: 'var(--success)',
  Rejected: 'color-mix(in oklab, var(--muted-foreground) 45%, transparent)',
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.05 } },
}

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const } },
}

/** A titled dashboard panel. */
function Panel({ title, description, action, className, children }: {
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <motion.section variants={itemVariants} className={`solid-panel flex flex-col p-5 sm:p-6 ${className ?? ''}`}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-base font-medium text-foreground">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      <div className="flex-1 min-w-0">{children}</div>
    </motion.section>
  )
}

function PanelLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
    >
      <ArrowUpRight className="size-4" aria-hidden />
    </Link>
  )
}

function EmptyNote({ text = 'No data yet.' }: { text?: string }) {
  return (
    <div className="relative isolate flex h-full min-h-32 flex-col items-center justify-center gap-2 overflow-hidden rounded-xl text-center text-sm text-muted-foreground">
      <HalftoneField cell={12} className="absolute inset-0 -z-10 size-full opacity-70 [mask-image:radial-gradient(closest-side,black,transparent)]" />
      <Activity className="size-5 opacity-60" aria-hidden />
      {text}
    </div>
  )
}

function initials(name: string) {
  return name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
}

export default function DashboardPage() {
  const [drives, setDrives] = useState<DriveResponse[]>([])
  const [allApplicants, setAllApplicants] = useState<(ApplicantResponse & { driveName?: string })[]>([])
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [range, setRange] = useState<7 | 30>(7)
  const [trend, setTrend] = useState<AnalyticsResponse['recent_trend'] | null>(null)

  useEffect(() => {
    async function fetchData() {
      try {
        // Three requests total; the list endpoint already embeds the interview.
        const [drivesData, page, totals] = await Promise.all([
          api.listDrives(),
          api.listApplicants({ limit: 100 }),
          api.getAnalytics(),
        ])
        setDrives(drivesData)
        setAnalytics(totals)
        const names = new Map(drivesData.map((d) => [d.id, d.name]))
        setAllApplicants(
          page.items.map((a) => ({ ...a, driveName: names.get(a.drive_id) })),
        )
      } catch (err) {
        console.error('Failed to fetch dashboard data:', err)
      } finally {
        setLoading(false)
      }
    }
    fetchData()
  }, [])

  // Only the trend changes with the range; the rest of the page keeps its data.
  useEffect(() => {
    if (range === 7) return
    api.getAnalytics(range).then((a) => setTrend(a.recent_trend)).catch(() => setTrend(null))
  }, [range])

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading overview">
        <Skeleton className="h-12 w-64" />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    )
  }

  const activeDrives = drives.filter((d) => d.status === 'active')
  // Interview counts and the average come from the analytics endpoint, so
  // they cover every applicant, not just the latest page.
  const totalApplicants = drives.reduce((sum, d) => sum + d.applicant_count, 0)
  const interviewed = analytics?.total_interviews ?? 0
  const avgScore = interviewed ? analytics?.avg_score ?? 0 : null
  const recentApplicants = allApplicants.slice(0, 6)
  const stage = (name: string) => analytics?.status_distribution.find((d) => d.name === name)?.value ?? 0
  const toReview = stage('Submitted')
  const toDecide = stage('Interviewed')
  // The people behind those numbers, longest-waiting first, each one click away.
  const waiting = allApplicants
    .filter((a) => a.status === 'submitted' || a.status === 'interviewed')
    .sort((x, y) => new Date(x.applied_at).getTime() - new Date(y.applied_at).getTime())
  const seeAll = toReview && !toDecide ? '?status=submitted' : toDecide && !toReview ? '?status=interviewed' : ''
  const pipelineTotal = analytics?.status_distribution.reduce((n, d) => n + d.value, 0) ?? 0
  // Only worth saying when one stage clearly leads.
  const [first, second] = [...(analytics?.status_distribution ?? [])].sort((a, b) => b.value - a.value)
  const busiest = first && (!second || first.value > second.value) ? first : null

  return (
    <motion.div variants={containerVariants} initial="hidden" animate="visible" className="space-y-6">
      {/* Header */}
      <motion.div variants={itemVariants} className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold text-foreground">Overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Metrics and recent activity across all your recruitment drives.
          </p>
        </div>
        <Button asChild className="shrink-0">
          <Link href="/dashboard/drives/new">
            <Plus className="h-4 w-4" aria-hidden />
            New drive
          </Link>
        </Button>
      </motion.div>

      {/* KPIs */}
      <motion.div variants={itemVariants} className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active drives" value={activeDrives.length} note={`${drives.length} in total`} icon={FolderOpen} tone="cobalt" href="/dashboard/drives" />
        <StatCard label="Total applicants" value={totalApplicants} note={`Across ${drives.length} drives`} icon={Users} tone="lime" href="/dashboard/applicants" />
        <StatCard
          label="Interviews completed"
          value={interviewed}
          note={`${Math.max(totalApplicants - interviewed, 0)} not yet completed`}
          icon={Brain}
          tone="cobalt"
          href="/dashboard/applicants"
        />
        <StatCard
          label="Avg. answered"
          value={avgScore}
          suffix="%"
          note={interviewed ? `From ${interviewed} interviews` : 'No interviews yet'}
          icon={TrendingUp}
          tone="lime"
          href="/dashboard/analytics"
        />
      </motion.div>

      {/* Trend and pipeline */}
      <div className="grid gap-5 lg:grid-cols-3 [&>*]:min-w-0">
        <Panel
          title="Applications"
          description={`New applications over the last ${range} days`}
          action={
            <div className="flex items-center gap-2">
            <GlassTabs active={range === 7 ? 0 : 1} role="group" aria-label="Range" className="flex rounded-full p-0.5 text-xs">
              {([7, 30] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={range === r}
                  data-glass-item
                  onClick={() => setRange(r)}
                  className={`rounded-full px-3 py-1 transition-colors duration-150 ${range === r ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {r}d
                </button>
              ))}
            </GlassTabs>
            <PanelLink href="/dashboard/analytics" label="Open analytics" />
            </div>
          }
          className="lg:col-span-2"
        >
          {analytics ? <TrendChart data={range === 30 && trend ? trend : analytics.recent_trend} height={340} /> : <EmptyNote />}
        </Panel>
        <Panel title="Pipeline status" description="Where every applicant is now">
          {analytics?.status_distribution.length ? (
            <>
              <DonutChart data={analytics.status_distribution} label="Applicants" colors={STATUS_COLORS} />
              {busiest && (
                <p className="mt-5 flex gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
                  <Lightbulb className="size-3.5 shrink-0 text-success" aria-hidden />
                  <span>
                    Most applicants are at <span className="text-foreground">{busiest.name.toLowerCase()}</span> ({busiest.value} of {pipelineTotal}).
                  </span>
                </p>
              )}
            </>
          ) : (
            <EmptyNote />
          )}
        </Panel>
      </div>

      {/* What needs you, completion and drives */}
      <div className="grid gap-5 lg:grid-cols-3 [&>*]:min-w-0">
        <motion.section
          variants={itemVariants}
          className="flex flex-col justify-between gap-6 rounded-2xl border border-primary/30 bg-primary/10 p-5 sm:p-6"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-link">
              <Lightbulb className="size-3.5" aria-hidden />
              Needs you
            </span>
            {toReview + toDecide > 0 ? (
              <p className="mt-4 text-base font-medium leading-snug text-foreground text-balance">
                {toReview > 0 && <><span className="font-mono text-link">{toReview}</span> {toReview === 1 ? 'submission is' : 'submissions are'} waiting for review</>}
                {toReview > 0 && toDecide > 0 && ' and '}
                {toDecide > 0 && <><span className="font-mono text-link">{toDecide}</span> interviewed {toDecide === 1 ? 'candidate needs' : 'candidates need'} a decision</>}.
              </p>
            ) : (
              <p className="mt-4 text-xl font-medium leading-snug text-foreground">You are all caught up.</p>
            )}
            {waiting.length > 0 && (
              <ul className="mt-4 space-y-1.5">
                {waiting.slice(0, 3).map((a) => (
                  <li key={a.id}>
                    <Link
                      href={`/dashboard/applicants/${a.id}`}
                      className="raised-sm group flex items-center gap-3 rounded-xl border border-border bg-card/70 px-3 py-2 transition-colors duration-150 hover:border-primary/40"
                    >
                      <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full bg-secondary text-2xs font-medium text-foreground">
                        {initials(a.name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-foreground">{a.name}</span>
                        <span className="block truncate text-2xs text-muted-foreground">{a.driveName || a.primary_domain}</span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-2xs font-medium ${a.status === 'submitted' ? 'bg-primary/15 text-link' : 'bg-success/15 text-success'}`}>
                        {a.status === 'submitted' ? 'Review' : 'Decide'}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {waiting.length > 3 && (
            <Link
              href={`/dashboard/applicants${seeAll}`}
              className="group inline-flex items-center gap-1.5 self-start text-sm font-medium text-link"
            >
              See all {waiting.length}
              <ArrowRight className="size-4 transition-transform duration-150 group-hover:translate-x-0.5" aria-hidden />
            </Link>
          )}
        </motion.section>

        <Panel title="Interview completion" description="Average share of questions answered">
          {avgScore == null ? (
            <EmptyNote text="Appears after the first completed interview." />
          ) : (
            <>
              <ScoreGauge value={avgScore} label="Average answered" />
              <p className="mt-2 text-center text-xs text-muted-foreground">
                From {interviewed} completed AI {interviewed === 1 ? 'interview' : 'interviews'}
              </p>
            </>
          )}
        </Panel>

        <Panel
          title="Active drives"
          description="Your most recent recruitment pipelines"
          action={<PanelLink href="/dashboard/drives" label="View all drives" />}
        >
          {activeDrives.length === 0 ? (
            <EmptyNote text="No active drives. Create one to get started." />
          ) : (
            <ul className="-mx-2 divide-y divide-border">
              {activeDrives.slice(0, 4).map((drive) => (
                <li key={drive.id}>
                  <Link
                    href={`/dashboard/drives/${drive.id}`}
                    className="group flex items-center justify-between gap-4 rounded-lg px-2 py-3 transition-colors duration-150 hover:bg-secondary/60"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground group-hover:text-link">{drive.name}</p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">{drive.domain}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-4 text-sm">
                      <span className="flex items-center gap-1.5 text-muted-foreground" aria-label={`${drive.applicant_count} applicants`}>
                        <Users className="size-3.5" aria-hidden />
                        <span className="font-mono tabular-nums text-foreground">{drive.applicant_count}</span>
                      </span>
                      <ArrowUpRight className="size-4 text-muted-foreground transition-transform duration-150 group-hover:-translate-y-px group-hover:translate-x-px group-hover:text-foreground" aria-hidden />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {/* Latest candidates */}
      <Panel
        title="Latest candidates"
        description="Recently applied or interviewed"
        action={<PanelLink href="/dashboard/applicants" label="View all candidates" />}
      >
        {recentApplicants.length === 0 ? (
          <EmptyNote text="No applicants yet." />
        ) : (
          <div className="-mx-5 overflow-x-auto sm:-mx-6">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs text-muted-foreground">
                  <th scope="col" className="px-5 pb-3 font-normal sm:px-6">Candidate</th>
                  <th scope="col" className="px-3 pb-3 font-normal">Drive</th>
                  <th scope="col" className="px-3 pb-3 font-normal">Applied</th>
                  <th scope="col" className="px-3 pb-3 font-normal">Status</th>
                  <th scope="col" className="px-5 pb-3 text-right font-normal sm:px-6">Answered</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {recentApplicants.map((a) => (
                  <tr key={a.id} className="transition-colors duration-150 hover:bg-secondary/40">
                    <td className="px-5 py-3 sm:px-6">
                      <Link href={`/dashboard/applicants/${a.id}`} className="flex items-center gap-3 hover:text-link">
                        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-secondary text-2xs font-medium">
                          {initials(a.name)}
                        </span>
                        <span className="truncate font-medium">{a.name}</span>
                      </Link>
                    </td>
                    <td className="max-w-[180px] truncate px-3 py-3 text-muted-foreground">{a.driveName || a.primary_domain}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-muted-foreground">
                      {formatDistanceToNow(new Date(a.applied_at), { addSuffix: true })}
                    </td>
                    <td className="px-3 py-3"><StatusBadge status={a.status} /></td>
                    <td className="px-5 py-3 text-right font-mono tabular-nums sm:px-6">
                      {a.interview?.total_score != null ? (
                        <span className="text-foreground">{a.interview.total_score}%</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </motion.div>
  )
}
