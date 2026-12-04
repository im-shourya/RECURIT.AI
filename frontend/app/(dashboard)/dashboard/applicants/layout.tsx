import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Candidates | RECRUIT.AI',
  description: 'Review and decide on candidates across your recruitment drives.',
}

export default function ApplicantsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
