import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Drives',
}

export default function DrivesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
