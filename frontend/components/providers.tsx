'use client'

import { MotionConfig } from 'framer-motion'
import { AuthProvider } from '@/lib/auth-context'

export function Providers({ children }: { children: React.ReactNode }) {
  // reducedMotion="user" makes every entrance animation honour the OS setting
  return (
    <MotionConfig reducedMotion="user">
      <AuthProvider>{children}</AuthProvider>
    </MotionConfig>
  )
}
