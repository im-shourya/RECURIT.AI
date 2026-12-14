'use client'

import { useEffect, useState } from 'react'
import { useTheme } from 'next-themes'
import { Monitor, Moon, Sun } from '@/components/icons'

import { cn } from '@/lib/utils'
import { GlassTabs } from '@/components/ui/liquid-glass'

const OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
] as const

/**
 * Light / dark / system, as a segmented control.
 *
 * Compact (icons only) in the footer and the account menu; labelled on the
 * settings page, where there is room to say what each option is.
 */
export function ThemeSwitcher({ labelled = false }: { labelled?: boolean }) {
  const { theme, setTheme } = useTheme()
  // The stored theme is only known after mount; until then nothing is
  // shown as selected, so the server and client render the same markup.
  const [mounted, setMounted] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect -- standard mounted flag to avoid hydration mismatch
  useEffect(() => setMounted(true), [])

  return (
    <GlassTabs
      active={mounted ? OPTIONS.findIndex((o) => o.value === theme) : null}
      role="radiogroup"
      aria-label="Appearance"
      className="inline-flex rounded-lg p-0.5"
    >
      {OPTIONS.map(({ value, label, icon: Icon }) => {
        const selected = mounted && theme === value
        return (
          <button
            key={value}
            type="button"
            role="radio"
            data-glass-item
            aria-checked={selected}
            aria-label={labelled ? undefined : label}
            title={labelled ? undefined : label}
            onClick={() => setTheme(value)}
            className={cn(
              'flex items-center justify-center gap-2 rounded-md text-muted-foreground transition-colors',
              labelled ? 'h-9 px-4 text-sm font-medium' : 'h-7 w-8',
              selected
                ? 'text-foreground'
                : 'hover:text-foreground',
            )}
          >
            <Icon className="size-4" aria-hidden="true" />
            {labelled && label}
          </button>
        )
      })}
    </GlassTabs>
  )
}
