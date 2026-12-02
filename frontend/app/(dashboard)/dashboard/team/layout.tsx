import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Team | RECRUIT.AI',
  description: 'Invite members to your organisation and manage their roles.',
}

export default function TeamLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
