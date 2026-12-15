import * as React from 'react'

import { cn } from '@/lib/utils'
import { Squircle } from './squircle'

// Shared by Input and Textarea so every text field looks the same.
// aria-invalid sits on the inner control, so the frame reads it with :has().
export const FIELD_FRAME =
  'group relative flex w-full min-w-0 rounded-[10px] transition-shadow duration-150 ' +
  'focus-within:shadow-[0_0_0_3px_color-mix(in_oklab,var(--ring)_18%,transparent)] ' +
  'has-[[aria-invalid=true]]:shadow-[0_0_0_3px_color-mix(in_oklab,var(--destructive)_15%,transparent)]'
export const FIELD_STROKE =
  'stroke-input transition-[stroke] duration-150 group-hover:stroke-muted-foreground/50 ' +
  'group-focus-within:stroke-ring group-has-[[aria-invalid=true]]:stroke-destructive'
export const FIELD_FILL =
  'absolute inset-0 z-[0] pointer-events-none bg-background/60 shadow-[var(--inset)] dark:bg-black/20'

function Input({ className, type, style, ...props }: React.ComponentProps<'input'>) {
  return (
    <div className={cn(FIELD_FRAME, 'h-9', className)} style={style}>
      <Squircle
        cornerRadius={10}
        cornerSmoothing={1}
        borderClassName={FIELD_STROKE}
        className={FIELD_FILL}
      />
      <input
        type={type}
        data-slot="input"
        className={cn(
          'relative z-10 w-full bg-transparent px-3 py-1 text-base outline-none',
          'file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium',
          'placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground',
          'disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm'
        )}
        {...props}
      />
    </div>
  )
}

export { Input }
