import type { LucideIcon } from 'lucide-react'

import { CountUp } from '@/components/ui/count-up'
import { cn } from '@/lib/utils'

/** A KPI tile: label and icon, a large counted-up number, one line of context. */
export function StatCard({
  label,
  value,
  suffix,
  note,
  icon: Icon,
  ai = false,
}: {
  label: string
  /** null renders an em dash, for metrics with no data yet. */
  value: number | null
  suffix?: string
  note: string
  icon: LucideIcon
  /** Violet when the number comes from the AI. */
  ai?: boolean
}) {
  return (
    <div className="solid-panel flex flex-col gap-5 p-5">
      <div className="flex items-center gap-2.5">
        <span
          className={cn(
            'flex size-8 items-center justify-center rounded-lg border border-border',
            ai ? 'bg-ai-subtle' : 'bg-secondary text-muted-foreground',
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
      <div>
        <div className={cn('font-mono text-4xl font-medium tracking-tight tabular-nums', ai ? 'text-ai' : 'text-foreground')}>
          {value == null ? '—' : <CountUp value={value} suffix={suffix} />}
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">{note}</p>
      </div>
    </div>
  )
}
