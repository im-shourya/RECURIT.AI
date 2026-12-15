'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Navbar } from '@/components/navbar'
import { Footer } from '@/components/footer'
import { closestRoute } from '@/lib/closest-route'
import {
  AlertCircle,
  Lock,
  ShieldX,
  Clock,
  GitBranch,
  Gauge,
  ServerCrash,
  Wifi,
  Server,
  Timer,
  ArrowLeft,
  Check,
  CornerDownRight,
  X,
  Home,
  LogIn,
  RefreshCw,
  Mail,
} from '@/components/icons'
import type { IconComponent } from '@/components/icons'

// ── Error variant configuration ──────────────────────────────────────

interface ErrorVariant {
  code: number
  title: string
  description: string
  icon?: IconComponent
  primary: {
    label: string
    action: 'dashboard' | 'back' | 'signin' | 'retry' | 'support'
  }
  secondary?: {
    label: string
    action: 'dashboard' | 'back' | 'signin' | 'retry' | 'support'
  }
}

const errorVariants: Record<number, ErrorVariant> = {
  400: {
    code: 400,
    title: 'Bad Request',
    description: 'The request could not be processed. Please check the information and try again.',
    icon: AlertCircle,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go back', action: 'back' },
  },
  401: {
    code: 401,
    title: 'Session Expired',
    description: 'Your session has expired. Please sign in again to continue.',
    icon: Lock,
    primary: { label: 'Sign in again', action: 'signin' },
    secondary: { label: 'Go back', action: 'back' },
  },
  403: {
    code: 403,
    title: 'Access Denied',
    description: "You don't have permission to view this page. Contact your administrator if you believe this is an error.",
    icon: ShieldX,
    primary: { label: 'Go to Dashboard', action: 'dashboard' },
    secondary: { label: 'Contact support', action: 'support' },
  },
  404: {
    code: 404,
    title: 'Page Not Found',
    description: "This page doesn't exist. It may have been moved or the link may be incorrect.",
    primary: { label: 'Go home', action: 'dashboard' },
    secondary: { label: 'Go back', action: 'back' },
  },
  408: {
    code: 408,
    title: 'Request Timeout',
    description: 'The request took too long to complete. Please check your connection and try again.',
    icon: Clock,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go back', action: 'back' },
  },
  409: {
    code: 409,
    title: 'Conflict',
    description: 'This action conflicts with the current state. The resource may have been modified.',
    icon: GitBranch,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go back', action: 'back' },
  },
  429: {
    code: 429,
    title: 'Too Many Requests',
    description: 'Too many requests were made. Please wait a moment before trying again.',
    icon: Gauge,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go back', action: 'back' },
  },
  500: {
    code: 500,
    title: 'Something Went Wrong',
    description: 'An unexpected error occurred. Our team has been notified.',
    icon: ServerCrash,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go to Dashboard', action: 'dashboard' },
  },
  502: {
    code: 502,
    title: 'Bad Gateway',
    description: 'The service could not complete the request. Please try again in a moment.',
    icon: Wifi,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go to Dashboard', action: 'dashboard' },
  },
  503: {
    code: 503,
    title: 'Service Unavailable',
    description: 'The service is temporarily unavailable. We are working to restore it as quickly as possible.',
    icon: Server,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go to Dashboard', action: 'dashboard' },
  },
  504: {
    code: 504,
    title: 'Gateway Timeout',
    description: 'The service took too long to respond. Please try again shortly.',
    icon: Timer,
    primary: { label: 'Try again', action: 'retry' },
    secondary: { label: 'Go to Dashboard', action: 'dashboard' },
  },
}

// ── Action button helpers ────────────────────────────────────────────

const ACTION_ICONS: Record<string, IconComponent> = {
  dashboard: Home,
  back: ArrowLeft,
  signin: LogIn,
  retry: RefreshCw,
  support: Mail,
}

function ActionIcon({ action, className }: { action: string; className?: string }) {
  const Icon = ACTION_ICONS[action] ?? ArrowLeft
  return <Icon className={className} />
}

function getActionHref(action: string): string | null {
  switch (action) {
    case 'dashboard': return '/'
    case 'signin': return '/auth/login'
    case 'support': return 'mailto:support@shouryaparashar.in'
    default: return null
  }
}

// ── Animation config ─────────────────────────────────────────────────

const appleEase = [0.25, 0.1, 0.25, 1] as const


// ── Shared error page component ──────────────────────────────────────

interface ErrorPageProps {
  /** HTTP status code or custom error code */
  code: number
  /** Override the default title */
  title?: string
  /** Override the default description */
  description?: string
  /** Called when the user clicks "Try again" */
  onRetry?: () => void
  /** Called when the user clicks "Go back" */
  onBack?: () => void
}

export function ErrorPage({
  code,
  title,
  description,
  onRetry,
  onBack,
}: ErrorPageProps) {
  const prefersReducedMotion = useReducedMotion()
  const variant = errorVariants[code] || errorVariants[500]

  const resolvedTitle = title || variant.title
  const resolvedDescription = description || variant.description

  const Icon = variant.icon

  const handleAction = (action: string) => {
    if (action === 'retry' && onRetry) {
      onRetry()
      return
    }
    if (action === 'back') {
      if (onBack) {
        onBack()
      } else if (typeof window !== 'undefined') {
        window.history.back()
      }
      return
    }
    const href = getActionHref(action)
    if (href && typeof window !== 'undefined') {
      window.location.href = href
    }
  }

  const primaryHref = getActionHref(variant.primary.action)
  const secondaryHref = variant.secondary ? getActionHref(variant.secondary.action) : null

  return (
    <div className="min-h-screen flex items-center justify-center px-4 sm:px-6 bg-background">
      <div className="w-full max-w-lg text-center">
        {/* Error Code */}
        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, ease: appleEase }}
        >
          <span className="text-[8rem] sm:text-[10rem] font-bold leading-none tracking-tighter text-foreground/[0.06] select-none block">
            {variant.code}
          </span>
        </motion.div>

        {/* Icon */}
        {Icon && (
          <motion.div
            initial={prefersReducedMotion ? {} : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08, ease: appleEase }}
            className="-mt-12 mb-6 flex justify-center"
          >
            <div className="h-12 w-12 rounded-xl bg-primary/8 flex items-center justify-center text-link">
              <Icon className="h-6 w-6" />
            </div>
          </motion.div>
        )}

        {/* Title */}
        <motion.h1
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.14, ease: appleEase }}
          className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground mb-3"
        >
          {resolvedTitle}
        </motion.h1>

        {/* Description */}
        <motion.p
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2, ease: appleEase }}
          className="text-base text-muted-foreground leading-relaxed max-w-sm mx-auto mb-10"
        >
          {resolvedDescription}
        </motion.p>

        {/* Actions */}
        <motion.div
          initial={prefersReducedMotion ? {} : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.26, ease: appleEase }}
          className="flex flex-col sm:flex-row items-center justify-center gap-3"
        >
          {/* Primary action */}
          {primaryHref && variant.primary.action !== 'retry' ? (
            <Button
              asChild
              className="w-full sm:w-auto h-11 px-6 text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary-hover rounded-lg"
            >
              <Link href={primaryHref}>
                <ActionIcon action={variant.primary.action} className="mr-2 h-4 w-4" />
                {variant.primary.label}
              </Link>
            </Button>
          ) : (
            <Button
              onClick={() => handleAction(variant.primary.action)}
              className="w-full sm:w-auto h-11 px-6 text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary-hover rounded-lg"
            >
              <ActionIcon action={variant.primary.action} className="mr-2 h-4 w-4" />
              {variant.primary.label}
            </Button>
          )}

          {/* Secondary action */}
          {variant.secondary && (
            secondaryHref && variant.secondary.action !== 'back' ? (
              <Button
                asChild
                variant="outline"
                className="w-full sm:w-auto h-11 px-6 text-sm font-medium rounded-lg hover:bg-secondary/40"
              >
                <Link href={secondaryHref}>
                  {variant.secondary && <ActionIcon action={variant.secondary.action} className="mr-2 h-4 w-4" />}
                  {variant.secondary.label}
                </Link>
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => handleAction(variant.secondary!.action)}
                className="w-full sm:w-auto h-11 px-6 text-sm font-medium rounded-lg hover:bg-secondary/40"
              >
                {variant.secondary && <ActionIcon action={variant.secondary.action} className="mr-2 h-4 w-4" />}
                {variant.secondary.label}
              </Button>
            )
          )}
        </motion.div>
      </div>
    </div>
  )
}

// ── Convenience exports ──────────────────────────────────────────────

type Visitor = 'recruiter' | 'candidate' | 'visitor'

const WHERE_NEXT: Record<Visitor, { href: string; label: string; hint: string }[]> = {
  recruiter: [
    { href: '/dashboard/drives', label: 'Drives', hint: 'Your open roles and apply links' },
    { href: '/dashboard/applicants', label: 'Applicants', hint: 'Everyone who applied' },
    { href: '/dashboard/settings', label: 'Settings', hint: 'Organization and account' },
  ],
  candidate: [],
  visitor: [
    { href: '/#how-it-works', label: 'How it works', hint: 'From apply link to decision' },
    { href: '/auth/login', label: 'Sign in', hint: 'For recruiters and teams' },
    { href: '/ai', label: 'How AI is used', hint: 'What it does and who decides' },
  ],
}

/** Candidate pages live behind private links; a broken one is almost always an old or cut-off link. */
const CANDIDATE_PATH = /^\/(apply|submit|interview|status)(\/|$)/

/**
 * Page not found, after Neon's: the site's own navbar and footer stay, the message sits
 * on the left with one button, and the brand's glyph field takes the place of a big "404".
 */
export function Error404() {
  const pathname = usePathname() ?? '/'
  const [visitor, setVisitor] = useState<Visitor>('visitor')
  const [suggestion, setSuggestion] = useState<string | null>(null)

  // Client-only facts: the signed-in hint cookie and the typo guess.
  useEffect(() => {
    if (CANDIDATE_PATH.test(pathname)) setVisitor('candidate')
    else if (document.cookie.split('; ').some((c) => c.startsWith('recruit_signed_in='))) setVisitor('recruiter')
    setSuggestion(closestRoute(pathname))
  }, [pathname])

  const candidate = visitor === 'candidate'
  const links = WHERE_NEXT[visitor]

  return (
    <div className="relative flex min-h-screen flex-col bg-background">
      <Navbar />
      <main id="main-content" className="flex flex-1 items-center pt-28 pb-20">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-16 px-4 sm:px-6 lg:grid-cols-[1fr_28rem] lg:px-8">
          <div className="max-w-xl">
            <h1 className="text-5xl font-semibold tracking-tight text-balance sm:text-6xl">
              {candidate ? 'This link has expired.' : 'Page not found.'}
            </h1>
            <p className="mt-5 text-lg leading-relaxed text-muted-foreground">
              {candidate
                ? 'Links to applications and interviews are private and can stop working. Ask the company that sent it for a new one.'
                : 'This address does not lead anywhere. It may have moved, or the link was cut off.'}
            </p>

            {/* Candidate paths carry a private token, so only other addresses are echoed back */}
            {!candidate && (
              <div className="mt-8 space-y-3">
                <p className="truncate font-mono text-sm text-muted-foreground line-through decoration-destructive/70">{pathname}</p>
                {suggestion && (
                  <p className="flex w-fit max-w-full items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
                    <CornerDownRight className="size-4 shrink-0" aria-hidden />
                    Did you mean
                    <Link href={suggestion} className="font-mono text-foreground underline underline-offset-4 hover:text-link">
                      {suggestion}
                    </Link>
                  </p>
                )}
              </div>
            )}

            <div className="mt-10 flex flex-wrap items-center gap-5">
              <Button asChild size="lg">
                <Link href={visitor === 'recruiter' ? '/dashboard' : '/'}>
                  {visitor === 'recruiter' ? 'Go to dashboard' : 'Go home'}
                </Link>
              </Button>
              <button
                type="button"
                onClick={() => window.history.back()}
                className="inline-flex items-center gap-1.5 rounded-md text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden />
                Back
              </button>
            </div>

            {links.length > 0 && (
              <nav aria-label="Other pages" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                {links.map((l) => (
                  <Link key={l.href} href={l.href} className="text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline">
                    {l.label}
                  </Link>
                ))}
              </nav>
            )}
          </div>

          <RejectedPage path={candidate ? '/private-link' : pathname} />
        </div>
      </main>
      <Footer />
    </div>
  )
}

const ENTER = 'animate-in fade-in slide-in-from-bottom-4 duration-700 fill-mode-both motion-reduce:animate-none'

/**
 * The picture in place of a big "404", after Neon's mascot collage: the product's own
 * application card and status tracker, where even the page gets turned down.
 */
function RejectedPage({ path }: { path: string }) {
  const checks = [
    { label: 'Link opened', ok: true },
    { label: 'Address checked', ok: true },
    { label: 'Page found', ok: false },
  ]
  return (
    <div aria-hidden className="relative hidden h-[30rem] lg:block">
      {/* Behind: the application this "page" sent in */}
      <div className={`${ENTER} solid-panel absolute left-0 top-4 w-72 -rotate-6 p-5`}>
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-muted font-mono text-sm text-muted-foreground">404</span>
          <div className="min-w-0">
            <p className="text-sm font-medium">Applicant</p>
            <p className="truncate font-mono text-xs text-muted-foreground">{path}</p>
          </div>
        </div>
        <div className="mt-5 space-y-2.5">
          <span className="block h-2 w-full rounded-full bg-muted" />
          <span className="block h-2 w-4/5 rounded-full bg-muted" />
          <span className="block h-2 w-3/5 rounded-full bg-muted" />
        </div>
      </div>

      {/* In front: its progress, stopped at the last step */}
      <div style={{ animationDelay: '150ms' }} className={`${ENTER} solid-panel absolute bottom-6 right-0 w-80 rotate-3 space-y-4 p-5`}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Progress</p>
          <span className="flex items-center gap-1.5 rounded-full border border-destructive/30 bg-destructive-subtle px-2.5 py-0.5 text-xs font-medium text-destructive">
            <span className="size-1.5 rounded-full bg-destructive" />
            Rejected
          </span>
        </div>
        <p className="text-lg font-semibold tracking-tight">2 of 3 checks passed</p>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full w-2/3 rounded-full bg-link" />
        </div>
        <ol className="space-y-1">
          {checks.map((c) => (
            <li key={c.label} className={`flex items-center gap-3 rounded-lg px-2 py-2 ${c.ok ? '' : 'bg-destructive-subtle'}`}>
              <span
                className={
                  c.ok
                    ? 'flex size-5 items-center justify-center rounded-full bg-foreground text-background'
                    : 'flex size-5 items-center justify-center rounded-full bg-destructive text-white'
                }
              >
                {c.ok ? <Check className="size-3" /> : <X className="size-3" />}
              </span>
              <span className={`text-sm font-medium ${c.ok ? '' : 'text-destructive'}`}>{c.label}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

export function Error500({ onRetry }: { onRetry?: () => void }) {
  return <ErrorPage code={500} onRetry={onRetry} />
}
