import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Confirm Email | RECRUIT.AI',
  // The URL carries a one-time sign-up token.
  robots: { index: false, follow: false },
}

export default function VerifyEmailLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
