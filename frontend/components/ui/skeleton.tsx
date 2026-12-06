import { cn } from '@/lib/utils'

/** A placeholder block in the shape of the content that is loading. */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-shimmer rounded-xl bg-muted', className)} />
}
