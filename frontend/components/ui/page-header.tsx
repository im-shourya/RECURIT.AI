import { cn } from '@/lib/utils'

export function PageHeader({ title, description, className }: { title: React.ReactNode; description?: React.ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <h1 className="text-3xl font-semibold tracking-tight">{title}</h1>
      {description != null && <p className="text-muted-foreground mt-1">{description}</p>}
    </div>
  )
}
