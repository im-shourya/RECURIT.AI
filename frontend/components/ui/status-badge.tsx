import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

// One status vocabulary for every surface; text stays foreground-ish for AA on tints.
const STATUS: Record<string, { label: string; className: string }> = {
  applied: { label: 'Applied', className: 'bg-secondary text-foreground' },
  submitted: { label: 'Submitted', className: 'bg-primary/10 text-foreground' },
  interview_sent: { label: 'Interview sent', className: 'bg-info/15 text-foreground' },
  interviewed: { label: 'Interviewed', className: 'bg-success/15 text-foreground' },
  selected: { label: 'Selected', className: 'bg-success text-white dark:text-[#04130A]' },
  rejected: { label: 'Rejected', className: 'bg-secondary text-foreground' },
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
