import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

// One status vocabulary for every surface. Tinted pills carry their own hue as
// text; each pair clears 4.5:1 in both themes. "Interviewed" is violet because
// the AI ran it; "Rejected" stays neutral on purpose.
const STATUS: Record<string, { label: string; className: string }> = {
  applied: { label: 'Applied', className: 'bg-secondary text-muted-foreground' },
  submitted: { label: 'Submitted', className: 'bg-primary-subtle' },
  interview_sent: { label: 'Interview sent', className: 'bg-info/12 text-info' },
  interviewed: { label: 'Interviewed', className: 'bg-ai-subtle' },
  selected: { label: 'Selected', className: 'bg-success text-success-foreground' },
  rejected: { label: 'Rejected', className: 'bg-secondary text-muted-foreground' },
}

export function statusLabel(status: string) {
  return STATUS[status]?.label ?? status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <Badge variant="secondary" className={cn(STATUS[status]?.className ?? 'bg-secondary text-foreground', className)}>
      {statusLabel(status)}
    </Badge>
  )
}
