import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Reset Password | RECRUIT.AI',
  description: 'Choose a new password for your RECRUIT.AI account.',
}

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
