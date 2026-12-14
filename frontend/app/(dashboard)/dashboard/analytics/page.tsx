'use client'

import { PageHeader } from '@/components/ui/page-header'
import { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Users, FolderOpen, Brain, TrendingUp, Activity } from '@/components/icons'

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StatCard } from '@/components/dashboard/stat-card'
import { BarsChart, DonutChart, TrendChart } from '@/components/dashboard/lazy-charts'
import { errMsg } from '@/lib/utils'
import { api, AnalyticsResponse } from '@/lib/api'

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.06 },
  },
}

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] as const } },
}

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    async function fetchAnalytics() {
      try {
        const res = await api.getAnalytics()
        setData(res)
      } catch (err: unknown) {
        setError(errMsg(err) || 'Failed to load analytics data')
      } finally {
        setLoading(false)
      }
    }
    fetchAnalytics()
  }, [])

  if (loading) {
    return (
      <div className="space-y-8" aria-busy="true" aria-label="Loading analytics">
        <Skeleton className="h-12 w-72" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36" />)}
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Skeleton className="h-96 lg:col-span-2" />
          <Skeleton className="h-96" />
        </div>
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="flex flex-col items-center justify-center py-32 space-y-4">
        <div className="p-4 bg-destructive/10 rounded-full">
          <Activity className="h-8 w-8 text-destructive" />
        </div>
        <h2 className="text-xl font-semibold">Oops, something went wrong</h2>
        <p className="text-muted-foreground">{error}</p>
      </div>
    )
  }

  return (
    <motion.div 
      variants={containerVariants}
      initial="hidden"
      animate="visible"
      className="space-y-8 pb-10"
    >
      {/* Header */}
      <motion.div variants={itemVariants}><PageHeader title="Analytics & Reports" description="Deep dive into your recruitment data and candidate insights." /></motion.div>

      {/* Highlights Grid */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Total drives" value={data.total_drives} note={`${data.active_drives} active now`} icon={FolderOpen} tone="cobalt" />
        <StatCard label="Candidates" value={data.total_applicants} note="All-time applications" icon={Users} tone="lime" />
        <StatCard label="Interviews" value={data.total_interviews} note="Completed sessions" icon={Brain} tone="cobalt" />
        <StatCard
          label="Average answered"
          value={data.total_interviews ? data.avg_score : null}
          suffix="%"
          note="Across completed interviews"
          icon={TrendingUp}
          tone="lime"
        />
      </motion.div>

      {/* Row 1: Trend & Domains */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Trend Area Chart */}
        <motion.div variants={itemVariants} className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-link" />
                <CardTitle>Application Trend</CardTitle>
              </div>
              <CardDescription>Number of applications over the last 7 days</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="mt-2">
                <TrendChart data={data.recent_trend} height={300} />
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Domain Distribution */}
        <motion.div variants={itemVariants} className="lg:col-span-1">
          <Card className="h-full flex flex-col">
            <CardHeader>
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-link" />
                <CardTitle>Domain Distribution</CardTitle>
              </div>
              <CardDescription>Candidate primary skills</CardDescription>
            </CardHeader>
            <CardContent className="flex-1">
              <DonutChart data={data.domain_distribution} label="Candidates" />
            </CardContent>
          </Card>
        </motion.div>
      </div>

      {/* Row 2: Scores & Status */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        {/* Score Distribution */}
        <motion.div variants={itemVariants}>
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Brain className="h-5 w-5 text-link" />
                <CardTitle>Completion distribution</CardTitle>
              </div>
              <CardDescription>Aggregate interview completion across all drives</CardDescription>
            </CardHeader>
            <CardContent>
              <BarsChart data={data.score_distribution} name="Candidates" color="var(--primary)" height={300} />
            </CardContent>
          </Card>
        </motion.div>

        {/* Status Distribution */}
        <motion.div variants={itemVariants}>
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <Activity className="h-5 w-5 text-link" />
                <CardTitle>Pipeline Status</CardTitle>
              </div>
              <CardDescription>Current stage of all applicants</CardDescription>
            </CardHeader>
            <CardContent>
              <BarsChart data={data.status_distribution} name="Candidates" color="var(--chart-3)" horizontal height={300} />
            </CardContent>
          </Card>
        </motion.div>
      </div>

    </motion.div>
  )
}