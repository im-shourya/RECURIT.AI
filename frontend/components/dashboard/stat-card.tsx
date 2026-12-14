import Link from 'next/link'
import { ArrowUpRight, type IconComponent } from '@/components/icons'

import { CountUp } from '@/components/ui/count-up'
import { cn } from '@/lib/utils'

const TONES = {
  cobalt: 'border-link/25 bg-link/12 text-link',
  lime: 'border-success/25 bg-success/12 text-success',
} as const

/** A KPI tile: label and icon, a large counted-up number, one line of context. */
export function StatCard({
  label,
  value,
  suffix,
  note,
  icon: Icon,
  tone,
  href,
}: {
  label: string
  /** null renders an em dash, for metrics with no data yet. */
  value: number | null
  suffix?: string
  note: string
  icon: IconComponent
  /** Tints the icon chip; neutral when omitted. */
  tone?: keyof typeof TONES
  /** Where the arrow in the corner goes. */
  href?: string
}) {
  return (
    <div className="solid-panel flex flex-col justify-between gap-5 p-5">
      <div className="flex items-center gap-2.5">
        <span className={cn('raised-sm flex size-8 items-center justify-center rounded-lg border', tone ? TONES[tone] : 'border-border bg-secondary text-muted-foreground')}>
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="text-sm text-muted-foreground">{label}</span>
        {href && (
          <Link
            href={href}
            aria-label={`Open ${label.toLowerCase()}`}
            className="ml-auto flex size-7 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
          >
            <ArrowUpRight className="size-3.5" aria-hidden />
          </Link>
        )}
      </div>
      <div>
        <div className="text-[2.75rem] font-semibold leading-none tracking-tight tabular-nums text-foreground">
          {value == null ? '—' : <CountUp value={value} suffix={suffix} />}
        </div>
        <p className="mt-2.5 text-xs text-muted-foreground">{note}</p>
      </div>
    </div>
  )
}
