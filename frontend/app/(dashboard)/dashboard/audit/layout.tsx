import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Activity | RECRUIT.AI',
  description: 'The audit trail of invitations, decisions and erasures for your organisation.',
}

export default function AuditLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
