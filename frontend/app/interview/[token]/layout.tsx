import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Interview | RECRUIT.AI',
  robots: { index: false, follow: false },
}

export default function InterviewLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
