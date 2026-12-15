import type { IconComponent } from '@/components/icons'

import { Spinner } from '@/components/ui/spinner'
import { cn } from '@/lib/utils'

type Tone = 'neutral' | 'success' | 'error'

const TONE: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  success: 'border-success/30 bg-success/10 text-success',
  error: 'border-destructive/30 bg-destructive/10 text-destructive',
}

/** The icon tile every status screen opens with: one size, one shape, colour only from the tone. */
export function StatusIcon({ icon: Icon, tone = 'neutral', className }: { icon: IconComponent; tone?: Tone; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('mx-auto flex size-12 items-center justify-center rounded-2xl border border-border bg-card', TONE[tone], className)}
    >
      <Icon className="size-5" />
    </span>
  )
}

/**
 * A whole-page message: success, an error, or a dead end. Icon tile, heading, a short
 * explanation and the way out, centred. Every such page uses this so they all read alike.
 */
export function StatusScreen({
  icon,
  tone = 'neutral',
  title,
  children,
  actions,
  wide = false,
}: {
  icon: IconComponent
  tone?: Tone
  title: string
  children?: React.ReactNode
  actions?: React.ReactNode
  wide?: boolean
}) {
  return (
    <main id="main-content" className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <div className={cn('w-full text-center', wide ? 'max-w-lg' : 'max-w-md')}>
        <StatusIcon icon={icon} tone={tone} />
        <h1 className="mt-6 text-xl font-semibold tracking-tight text-balance text-foreground">{title}</h1>
        {children && <div className="mt-2 space-y-4 text-sm leading-relaxed text-muted-foreground">{children}</div>}
        {actions && <div className="mt-8 flex flex-col items-center gap-3">{actions}</div>}
      </div>
    </main>
  )
}

/** A whole-page wait: the spinner always says what it is waiting for. */
export function LoadingScreen({ label }: { label: string }) {
  return (
    <main id="main-content" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6">
      <Spinner className="size-6 text-link" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </main>
  )
}
