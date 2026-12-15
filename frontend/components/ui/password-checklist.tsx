import { Check, Circle } from '@/components/icons'

import { cn } from '@/lib/utils'

/** Mirrors the backend's rules for a new password (schemas.py NewPassword). */
export const MIN_PASSWORD_LENGTH = 8

export const passwordChecks = (password: string) => [
  { label: `At least ${MIN_PASSWORD_LENGTH} characters`, ok: password.length >= MIN_PASSWORD_LENGTH },
  { label: 'An uppercase letter', ok: /\p{Lu}/u.test(password) },
  { label: 'A lowercase letter', ok: /\p{Ll}/u.test(password) },
  { label: 'A number', ok: /\p{Nd}/u.test(password) },
  { label: 'A symbol, like ! or @', ok: /[^\p{L}\p{N}]/u.test(password) },
]

export const isStrongPassword = (password: string) => passwordChecks(password).every((c) => c.ok)

/**
 * Rules that tick off as the person types. Pass `confirm` to add the "passwords match" rule.
 * Nothing is red until they start typing, so a blank form is not scolded.
 */
export function PasswordChecklist({ id, password, confirm }: { id?: string; password: string; confirm?: string }) {
  const rules = [
    ...passwordChecks(password).map((c) => ({ ...c, started: password.length > 0 })),
    ...(confirm === undefined
      ? []
      : [{ label: 'Both passwords match', ok: confirm.length > 0 && confirm === password, started: confirm.length > 0 }]),
  ]

  return (
    <ul id={id} aria-live="polite" className="space-y-1 text-xs">
      {rules.map(({ label, ok, started }) => (
        <li
          key={label}
          className={cn(
            'flex items-center gap-1.5 transition-colors duration-150',
            ok ? 'text-success' : started ? 'text-destructive' : 'text-muted-foreground',
          )}
        >
          {ok ? <Check className="size-3.5" aria-hidden /> : <Circle className="size-3.5" aria-hidden />}
          {label}
          <span className="sr-only">: {ok ? 'done' : 'not yet'}</span>
        </li>
      ))}
    </ul>
  )
}
