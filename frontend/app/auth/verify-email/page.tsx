'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { errMsg } from '@/lib/utils'
import { api } from '@/lib/api'

function VerifyEmail() {
  const token = useSearchParams().get('token') ?? ''
  const [error, setError] = useState(token ? '' : 'This link is not valid.')
  // The token is single use; React's dev double-run must not spend it twice.
  const started = useRef(false)

  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    api
      .verifyEmail({ token })
      // A full load so the app picks up the new session cookie.
      .then(() => window.location.assign('/dashboard'))
      .catch((err: unknown) => setError(errMsg(err) || 'This link is invalid or has expired.'))
  }, [token])

  if (!error) {
    return (
      <div className="flex flex-col items-center gap-4" role="status">
        <Spinner className="h-6 w-6" />
        <p className="text-sm text-muted-foreground">Confirming your email…</p>
      </div>
    )
  }

  return (
    <div className="text-center p-4 bg-muted/30 rounded-lg border border-border/50" role="alert">
      <p className="text-sm font-medium">{error}</p>
      <p className="text-xs text-muted-foreground mt-1">
        Links expire after 24 hours and work once. Sign up again for a new one, or sign in if
        you already confirmed.
      </p>
      <div className="mt-4 flex justify-center gap-2">
        <Button asChild variant="outline">
          <Link href="/auth/register">Sign up again</Link>
        </Button>
        <Button asChild>
          <Link href="/auth/login">Sign in</Link>
        </Button>
      </div>
    </div>
  )
}

export default function VerifyEmailPage() {
  return (
    <div className="flex flex-col space-y-6">
      <h1 className="text-2xl font-semibold tracking-tight text-center">Confirm your email</h1>
      {/* useSearchParams needs a Suspense boundary to keep the route static. */}
      <Suspense fallback={<div className="h-24" aria-hidden />}>
        <VerifyEmail />
      </Suspense>
    </div>
  )
}
