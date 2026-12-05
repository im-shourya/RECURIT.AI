'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { motion } from 'framer-motion'
import { formatDistanceToNow } from 'date-fns'
import { Activity, ArrowUpRight, Brain, FolderOpen, Plus, Sparkles, TrendingUp, Users } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { StatusBadge } from '@/components/ui/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { StatCard } from '@/components/dashboard/stat-card'
import { ScoreGauge } from '@/components/dashboard/score-gauge'
import { DonutChart, TrendChart } from '@/components/dashboard/lazy-charts'
import { api, type AnalyticsResponse, type DriveResponse, type ApplicantResponse } from '@/lib/api'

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
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-2 text-center text-sm text-muted-foreground">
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

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading overview">
        <Skeleton className="h-12 w-64" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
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
      <motion.div variants={itemVariants} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Active drives" value={activeDrives.length} note={`${drives.length} in total`} icon={FolderOpen} />
        <StatCard label="Total applicants" value={totalApplicants} note={`Across ${drives.length} drives`} icon={Users} />
        <StatCard
          label="Interviews completed"
          value={interviewed}
          note={`${Math.max(totalApplicants - interviewed, 0)} not yet completed`}
          icon={Brain}
          ai
        />
        <StatCard
          label="Avg. answered"
          value={avgScore}
          suffix="%"
          note={interviewed ? `From ${interviewed} interviews` : 'No interviews yet'}
          icon={TrendingUp}
          ai
        />
      </motion.div>

      {/* Trend and pipeline */}
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Panel
          title="Applications"
          description="New applications over the last 7 days"
          action={<PanelLink href="/dashboard/analytics" label="Open analytics" />}
          className="lg:col-span-2"
        >
          {analytics ? <TrendChart data={analytics.recent_trend} height={340} /> : <EmptyNote />}
        </Panel>
        <Panel title="Pipeline status" description="Where every applicant is now">
          {analytics?.status_distribution.length ? (
            <DonutChart data={analytics.status_distribution} label="Applicants" />
          ) : (
            <EmptyNote />
          )}
        </Panel>
      </div>

      {/* Completion and drives */}
      <div className="grid gap-4 lg:grid-cols-3 [&>*]:min-w-0">
        <Panel title="Interview completion" description="Average share of questions answered">
          {avgScore == null ? (
            <EmptyNote text="Appears after the first completed interview." />
          ) : (
            <>
              <ScoreGauge value={avgScore} label="Average answered" />
              <p className="mt-2 flex items-start gap-2 rounded-lg bg-ai-subtle px-3 py-2 text-xs">
                <Sparkles className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                From {interviewed} completed AI {interviewed === 1 ? 'interview' : 'interviews'}.
              </p>
            </>
          )}
        </Panel>

        <Panel
          title="Active drives"
          description="Your most recent recruitment pipelines"
          action={<PanelLink href="/dashboard/drives" label="View all drives" />}
          className="lg:col-span-2"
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
                        <span className="text-ai">{a.interview.total_score}%</span>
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
