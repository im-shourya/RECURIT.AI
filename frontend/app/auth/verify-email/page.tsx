'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { errMsg } from '@/lib/utils'
import { api } from '@/lib/api'

function VerifyEmail() {
  const token = useSearchParams().get('token') ?? ''
  const [error, setError] = useState(token ? '' : 'This link is not valid.')
  const [loading, setLoading] = useState(false)

  // Confirms on a click, never on load: a page that signed in by itself
  // would let another site sign a visitor into an account it controls.
  const confirm = async () => {
    setLoading(true)
    try {
      const result = await api.verifyEmail({ token })
      // A full load so the app picks up the new session cookie. With
      // two-factor on, the code step signs in instead.
      window.location.assign('mfa_required' in result ? '/auth/login?mfa=1' : '/dashboard')
    } catch (err: unknown) {
      setError(errMsg(err) || 'This link is invalid or has expired.')
      setLoading(false)
    }
  }

  if (!error) {
    return (
      <Button onClick={confirm} disabled={loading} className="w-full">
        {loading ? <Spinner className="h-4 w-4" /> : 'Confirm my email'}
      </Button>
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
