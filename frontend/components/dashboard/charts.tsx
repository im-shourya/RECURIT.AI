'use client'

import { useId, useState } from 'react'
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
 * Colours are theme tokens: shades of cobalt and lime, then grey.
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

/** The hovered day: a rounded pill behind the point, fading towards the axis. */
function PillCursor({ points, height, gradient }: { points?: { x: number; y: number }[]; height?: number; gradient: string }) {
  const p = points?.[0]
  if (!p || height == null) return null
  const w = 26
  return <rect x={p.x - w / 2} y={p.y - 8} width={w} height={Math.max(height - (p.y - 8) + 12, w)} rx={w / 2} fill={`url(#${gradient})`} />
}

/** The value in a bubble above the hovered point, with the day beside it. */
function BubbleTooltip({ active, payload, label }: TipProps) {
  if (!active || !payload?.length) return null
  return (
    <div className="flex -translate-y-2 items-baseline gap-1.5 rounded-full bg-foreground px-3 py-1 text-xs text-background shadow-elevation-2">
      <span className="font-mono font-semibold tabular-nums">{payload[0].value}</span>
      <span className="opacity-60">{label}</span>
    </div>
  )
}

/** An x-axis label; the hovered day's sits in a ring. */
function DayTick({ x, y, payload, active, short }: {
  x?: number; y?: number; payload?: { value: string }; active: string | null; short: boolean
}) {
  if (x == null || y == null || !payload) return null
  const text = short ? payload.value.split(' ')[1] : payload.value
  const on = payload.value === active
  const w = short ? 26 : 52
  return (
    <g transform={`translate(${x},${y + 10})`}>
      {on && <rect x={-w / 2} y={-11} width={w} height={22} rx={11} fill="none" stroke="var(--foreground)" strokeOpacity={0.5} />}
      <text textAnchor="middle" dy={4} fontSize={12} fill={on ? 'var(--foreground)' : 'var(--muted-foreground)'}>{text}</text>
    </g>
  )
}

/** Cobalt line over a dotted, fading fill; hovering a day raises a pill and a value bubble. */
export function TrendChart({ data, name = 'Applications', height = 280 }: { data: ChartDataPoint[]; name?: string; height?: number }) {
  const reduced = useReducedMotion()
  const id = useId().replace(/:/g, '')
  const [hovered, setHovered] = useState<number | null>(null)
  // A month of "Dec 06" labels would collide; show the day number only.
  const short = data.length > 10
  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart
        data={data}
        margin={{ top: 28, right: 12, left: -20, bottom: 8 }}
        onMouseMove={(s) => setHovered(typeof s?.activeTooltipIndex === 'number' ? s.activeTooltipIndex : null)}
        onMouseLeave={() => setHovered(null)}
      >
        <defs>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.32} />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
          </linearGradient>
          <pattern id={`${id}d`} width="10" height="10" patternUnits="userSpaceOnUse">
            <circle cx="5" cy="5" r="1" fill="var(--primary)" fillOpacity={0.35} />
          </pattern>
          <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--foreground)" stopOpacity={0.14} />
            <stop offset="100%" stopColor="var(--foreground)" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 6" vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="name"
          axisLine={false}
          tickLine={false}
          interval={short ? 1 : 0}
          tick={(props: { x?: number; y?: number; payload?: { value: string } }) => (
            // Ticks skip days at 30d, so match the day by name, not by index.
            <DayTick {...props} active={hovered == null ? null : data[hovered]?.name ?? null} short={short} />
          )}
        />
        <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={TICK} />
        <Tooltip
          content={<BubbleTooltip />}
          cursor={<PillCursor gradient={`${id}c`} />}
          position={{ y: 0 }}
          offset={-20}
          allowEscapeViewBox={{ x: true, y: true }}
        />
        <Area type="monotone" dataKey="value" stroke="none" fill={`url(#${id}f)`} isAnimationActive={!reduced} {...ANIMATION} />
        <Area
          type="monotone"
          dataKey="value"
          name={name}
          stroke="var(--primary)"
          strokeWidth={3}
          fill={`url(#${id}d)`}
          activeDot={{ r: 4, fill: 'var(--foreground)', stroke: 'var(--primary)', strokeWidth: 2 }}
          isAnimationActive={!reduced}
          {...ANIMATION}
        />
      </AreaChart>
    </ResponsiveContainer>
  )
}

/** Donut with the total in the middle and a legend list with dotted leaders. */
export function DonutChart({
  data,
  label = 'Total',
  colors,
}: {
  data: ChartDataPoint[]
  label?: string
  /** Fixed colour per slice name, e.g. one per status; others use the palette. */
  colors?: Record<string, string>
}) {
  const reduced = useReducedMotion()
  const total = data.reduce((sum, d) => sum + d.value, 0)
  const colorOf = (name: string, i: number) => colors?.[name] ?? CHART_COLORS[i % CHART_COLORS.length]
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
                <Cell key={d.name} fill={colorOf(d.name, i)} />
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
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: colorOf(d.name, i) }} />
            <span className="truncate text-muted-foreground">{d.name}</span>
            <span aria-hidden className="mx-1 flex-1 border-b border-dotted border-border" />
            <span className="font-mono tabular-nums text-foreground">{total ? Math.round((d.value / total) * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Vertical or horizontal rounded bars in one series colour, fading along their length.
 * Axes are direct children: recharts 2 does not see axes wrapped in a fragment.
 */
export function BarsChart({
  data,
  name,
  color = 'var(--primary)',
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
  const id = useId().replace(/:/g, '')
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart
        data={data}
        layout={horizontal ? 'vertical' : 'horizontal'}
        margin={{ top: 12, right: 12, left: horizontal ? 8 : -20, bottom: 0 }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1={horizontal ? 0 : 1} x2={horizontal ? 1 : 0} y2="0">
            <stop offset="0%" stopColor={color} stopOpacity={0.45} />
            <stop offset="100%" stopColor={color} stopOpacity={1} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 6" vertical={horizontal} horizontal={!horizontal} stroke="var(--border)" />
        <XAxis
          type={horizontal ? 'number' : 'category'}
          dataKey={horizontal ? undefined : 'name'}
          allowDecimals={false}
          axisLine={false}
          tickLine={false}
          tick={TICK}
          dy={horizontal ? 0 : 8}
        />
        <YAxis
          type={horizontal ? 'category' : 'number'}
          dataKey={horizontal ? 'name' : undefined}
          allowDecimals={false}
          axisLine={false}
          tickLine={false}
          tick={horizontal ? { ...TICK, fill: 'var(--foreground)' } : TICK}
          width={horizontal ? 110 : 60}
        />
        <Tooltip content={<ChartTooltip />} cursor={{ fill: 'var(--foreground)', fillOpacity: 0.04 }} />
        <Bar
          dataKey="value"
          name={name}
          fill={`url(#${id})`}
          radius={999}
          barSize={horizontal ? 18 : 32}
          minPointSize={4}
          isAnimationActive={!reduced}
          {...ANIMATION}
        />
      </BarChart>
    </ResponsiveContainer>
  )
}
