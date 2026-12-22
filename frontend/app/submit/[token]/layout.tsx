import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Submit Application',
  robots: { index: false, follow: false },
}

export default function SubmitLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
