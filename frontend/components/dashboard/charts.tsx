'use client'

import { useId } from 'react'
import { useReducedMotion } from 'framer-motion'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import type { ChartDataPoint } from '@/lib/api'

/*
 * The dashboard's charts in one place, so every page draws them the same way.
 * Heavy (recharts), so pages load this module with next/dynamic.
 * Colours are theme tokens: violet and cobalt lead, status colours stay out.
 */

export const CHART_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)', 'var(--chart-5)']

const TICK = { fill: 'var(--muted-foreground)', fontSize: 12 }
const ANIMATION = { animationDuration: 700, animationEasing: 'ease-out' as const }

type TipProps = {
  active?: boolean
  payload?: ReadonlyArray<{ name?: string | number; value?: string | number; payload: { fill?: string } }>
  label?: string | number
}

function ChartTooltip({ active, payload, label }: TipProps) {
  if (!active || !payload?.length) return null
  const { name, value, payload: point } = payload[0]
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-elevation-2">
      {label != null && <p className="mb-0.5 text-muted-foreground">{label}</p>}
      <p className="flex items-center gap-2 text-foreground">
        {point.fill && <span className="size-2 rounded-full" style={{ backgroundColor: point.fill }} />}
        {name}: <span className="font-mono font-medium tabular-nums">{value}</span>
      </p>
    </div>
  )
}

/** Cobalt line over a fading fill, with a highlight band under the hovered day. */
export function TrendChart({ data, name = 'Applications', height = 280 }: { data: ChartDataPoint[]; name?: string; height?: number }) {
  const reduced = useReducedMotion()
  const fill = useId()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 12, right: 8, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 6" vertical={false} stroke="var(--border)" />
        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={TICK} dy={8} />
        <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={TICK} />
        <Tooltip
          content={<ChartTooltip />}
          cursor={{ stroke: 'var(--foreground)', strokeOpacity: 0.06, strokeWidth: 28 }}
        />
        <Area
          type="monotone"
          dataKey="value"
          name={name}
          stroke="var(--primary)"
          strokeWidth={2.5}
          fill={`url(#${fill})`}
          activeDot={{ r: 5, fill: 'var(--background)', stroke: 'var(--primary)', strokeWidth: 2.5 }}
          style={{ filter: 'drop-shadow(0 6px 14px rgb(40 104 246 / 0.45))' }}
          isAnimationActive={!reduced}
          {...ANIMATION}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Donut with the total in the middle and a legend list with dotted leaders. */
export function DonutChart({ data, label = 'Total' }: { data: ChartDataPoint[]; label?: string }) {
  const reduced = useReducedMotion()
  const total = data.reduce((sum, d) => sum + d.value, 0)
  return (
    <div className="flex flex-col gap-6">
      <div className="relative mx-auto h-[180px] w-[180px]">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              innerRadius={62}
              outerRadius={88}
              paddingAngle={data.length > 1 ? 3 : 0}
              cornerRadius={4}
              stroke="none"
              isAnimationActive={!reduced}
              {...ANIMATION}
            >
              {data.map((d, i) => (
                <Cell key={d.name} fill={CHART_COLORS[i % CHART_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-medium tabular-nums text-foreground">{total.toLocaleString('en-US')}</span>
          <span className="text-xs text-muted-foreground">{label}</span>
        </div>
      </div>
      <ul className="space-y-2.5 text-sm">
        {data.map((d, i) => (
          <li key={d.name} className="flex items-center gap-2">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: CHART_COLORS[i % CHART_COLORS.length] }} />
            <span className="truncate text-muted-foreground">{d.name}</span>
            <span aria-hidden className="mx-1 flex-1 border-b border-dotted border-border" />
            <span className="font-mono tabular-nums text-foreground">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Vertical or horizontal bars in one series colour. */
export function BarsChart({
  data,
  name,
  color = 'var(--chart-1)',
  horizontal = false,
  height = 280,
}: {
  data: ChartDataPoint[]
  name: string
  color?: string
  horizontal?: boolean
  height?: number
}) {
  const reduced = useReducedMotion()
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={data}
        layout={horizontal ? 'vertical' : 'horizontal'}
        margin={{ top: 12, right: 8, left: horizontal ? 0 : -20, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 6" vertical={horizontal} horizontal={!horizontal} stroke="var(--border)" />
        {horizontal ? (
          <>
            <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} tick={TICK} />
            <YAxis type="category" dataKey="name" axisLine={false} tickLine={false} tick={{ ...TICK, fill: 'var(--foreground)' }} width={100} />
          </>
        ) : (
          <>
            <XAxis dataKey="name" axisLine={false} tickLine={false} tick={TICK} dy={8} />
            <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={TICK} />
          </>
        )}
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--foreground)', fillOpacity: 0.04 }} />
        <Bar
          dataKey="value"
          name={name}
          fill={color}
          radius={horizontal ? [0, 6, 6, 0] : [6, 6, 0, 0]}
          barSize={horizontal ? 20 : 36}
          isAnimationActive={!reduced}
          {...ANIMATION}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}
