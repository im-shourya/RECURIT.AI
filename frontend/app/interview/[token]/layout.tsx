import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Interview',
  robots: { index: false, follow: false },
}

export default function InterviewLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
