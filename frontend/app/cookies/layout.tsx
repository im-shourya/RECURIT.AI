import { Metadata } from 'next'

export const metadata: Metadata = {
  title: 'Cookies Policy',
}

export default function CookiesLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
