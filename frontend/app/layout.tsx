import type { Metadata, Viewport } from 'next'
import { Inter, JetBrains_Mono } from 'next/font/google'

import { ThemeProvider } from '@/components/theme-provider'
import { Providers } from '@/components/providers'
import { Toaster } from '@/components/ui/sonner'
import './globals.css'

// The fallback for platforms without SF Pro; Apple devices never load it
// into use, because the system font comes first in --font-sans.
const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
})

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
  weight: ['400', '500'],
})

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://recruitai.shouryaparashar.in'),
  title: 'RECRUIT.AI',
  description: 'Run recruitment drives for college clubs and small teams: one apply link, task submissions, recorded interviews and recruiter decisions in one place.',
  keywords: ['recruitment', 'AI', 'interviews', 'hiring', 'organizations', 'automation', 'AI recruitment platform',
    'automated interviews',
    'AI hiring software',
    'candidate screening AI',
    'interview automation tool'],
  authors: [
    { name: 'Shourya Parashar', url: 'https://recruitai.shouryaparashar.in' }
  ],
  creator: 'Shourya Parashar',
  publisher: 'RECRUIT.AI',
  alternates: {
    canonical: 'https://recruitai.shouryaparashar.in',
  },
  openGraph: {
    title: 'RECRUIT.AI – Recruitment drives for clubs and small teams',
    description: 'Run recruitment drives for college clubs and small teams: one apply link, task submissions, recorded interviews and recruiter decisions in one place.',
    url: 'https://recruitai.shouryaparashar.in',
    siteName: 'RECRUIT.AI',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RECRUIT.AI',
    description: 'Recruitment drives for clubs and small teams',
    images: ['/og-image.png'],
  },
  icons: {
    icon: [
      {
        url: '/icon.png',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon.png',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon.png',
        type: 'image/png',
      },
    ],
    apple: '/icon.png',
  },
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FBFBFD' },
    { media: '(prefers-color-scheme: dark)', color: '#0B0B0C' },
  ],
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
          <body className={`${inter.variable} ${jetbrainsMono.variable} font-sans antialiased`}>
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground"
            >
              Skip to content
            </a>
            <ThemeProvider
              attribute="class"
              defaultTheme="light"
              enableSystem
              disableTransitionOnChange
            >
              <Providers>{children}</Providers>
              <Toaster />
            </ThemeProvider>
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "Organization",
                  name: "RECRUIT.AI",
                  url: "https://recruitai.shouryaparashar.in",
                  logo: "https://recruitai.shouryaparashar.in/icon.png",
                }),
              }}
            />
          </body>
        </html>
  )
}
