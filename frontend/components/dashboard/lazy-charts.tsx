'use client'

import dynamic from 'next/dynamic'

import { Skeleton } from '@/components/ui/skeleton'

// recharts is the heaviest thing on the dashboard; load it after the page.
const loading = () => <Skeleton className="h-[280px] w-full" />

export const TrendChart = dynamic(() => import('./charts').then((m) => m.TrendChart), { ssr: false, loading })
export const DonutChart = dynamic(() => import('./charts').then((m) => m.DonutChart), { ssr: false, loading })
export const BarsChart = dynamic(() => import('./charts').then((m) => m.BarsChart), { ssr: false, loading })
