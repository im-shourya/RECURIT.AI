'use client'

import * as React from 'react'

import { Button } from './button'
import { cn } from '@/lib/utils'

const HOLD_MS = 1200

type HoldButtonProps = Omit<React.ComponentProps<typeof Button>, 'onClick' | 'asChild'> & {
  /** Runs once the button has been held for the full time. */
  onConfirm: () => void
}

/**
 * Press and hold to run an action that cannot be undone, in place of a confirm() pop-up.
 * A fill sweeps across while held; letting go early cancels. Space and Enter hold too.
 */
export function HoldButton({ onConfirm, children, className, disabled, title, ...props }: HoldButtonProps) {
  const [holding, setHolding] = React.useState(false)
  const timer = React.useRef<number | undefined>(undefined)

  const stop = React.useCallback(() => {
    window.clearTimeout(timer.current)
    setHolding(false)
  }, [])

  const start = () => {
    if (disabled) return
    setHolding(true)
    timer.current = window.setTimeout(() => {
      setHolding(false)
      onConfirm()
    }, HOLD_MS)
  }

  React.useEffect(() => stop, [stop])

  const isHoldKey = (e: React.KeyboardEvent) => e.key === ' ' || e.key === 'Enter'

  return (
    <Button
      {...props}
      disabled={disabled}
      title={title ?? 'Press and hold'}
      className={cn('select-none touch-none', className)}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (isHoldKey(e)) {
          e.preventDefault()
          if (!e.repeat) start()
        }
      }}
      onKeyUp={(e) => isHoldKey(e) && stop()}
      onBlur={stop}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 left-0 bg-current opacity-15"
        style={{ width: holding ? '100%' : '0%', transition: `width ${holding ? HOLD_MS : 150}ms linear` }}
      />
      <span className="relative inline-flex items-center gap-2">{children}</span>
      <span className="sr-only"> (press and hold to confirm)</span>
    </Button>
  )
}
