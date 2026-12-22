import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Apply',
  robots: { index: false, follow: false },
}

export default function ApplyLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
