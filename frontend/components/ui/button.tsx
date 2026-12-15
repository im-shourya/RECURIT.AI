'use client'

import * as React from 'react'
import { Slot, Slottable } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from '@/lib/utils'

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-[color,background-color,box-shadow,transform] duration-150 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--ring),inset_0_0_0_5px_var(--background)] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.22)] hover:bg-primary-hover',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline:
          'bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:hover:bg-input/50',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost:
          'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        link: 'text-link underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 gap-1.5 px-3 has-[>svg]:px-2.5',
        lg: 'h-10 px-6 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

import { useSquircle } from './squircle'
import { Spinner } from './spinner'

const Button = React.forwardRef<
  HTMLButtonElement,
  React.ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean; loading?: boolean }
>(
  ({ className, variant, size, asChild = false, loading = false, disabled, style, children, ...props }, forwardedRef) => {
    const Comp = asChild ? Slot : 'button'
    
    // Determine Squircle border based on variant
    const borderClassName = variant === 'outline' ? 'stroke-border dark:stroke-input' : undefined
    // 8–12px, matching the radius tokens: small controls 8, default 10, large 12.
    const cornerRadius = size === 'sm' || size === 'icon-sm' ? 8 : size === 'lg' || size === 'icon-lg' ? 12 : 10

    const { ref: squircleRef, clipStyle, svgOverlay } = useSquircle({
      cornerRadius,
      cornerSmoothing: 1,
      borderClassName
    })

    const ref = (node: HTMLButtonElement) => {
      squircleRef(node)
      if (typeof forwardedRef === 'function') forwardedRef(node)
      else if (forwardedRef) forwardedRef.current = node
    }

    return (
      <Comp
        ref={ref}
        data-slot="button"
        className={cn(buttonVariants({ variant, size, className }), "relative overflow-hidden")}
        style={{ borderRadius: cornerRadius, ...style, ...clipStyle }}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {/* Slottable puts the outline inside the child too, so asChild links get their border. */}
        {svgOverlay}
        {loading && <Spinner aria-hidden role={undefined} aria-label={undefined} />}
        <Slottable>{children}</Slottable>
      </Comp>
    )
  }
)
Button.displayName = 'Button'

export { Button, buttonVariants }
