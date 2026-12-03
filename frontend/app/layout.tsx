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

const siteUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://recruitai.shouryaparashar.in'
const description = 'AI-assisted hiring for companies and teams of any size: one apply link, task and project submissions, AI voice interviews and recruiter decisions in one place.'

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'RECRUIT.AI',
  description,
  authors: [
    { name: 'Shourya Parashar', url: 'https://recruitai.shouryaparashar.in' }
  ],
  creator: 'Shourya Parashar',
  publisher: 'RECRUIT.AI',
  openGraph: {
    title: 'RECRUIT.AI – AI-assisted hiring for companies and teams',
    description,
    url: '/',
    siteName: 'RECRUIT.AI',
    images: [
      {
        url: '/og-image.png',
        width: 1024,
        height: 1024,
        alt: 'RECRUIT.AI logo',
      },
    ],
    locale: 'en_US',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'RECRUIT.AI',
    description,
    creator: '@im_SParashar',
    images: [{ url: '/og-image.png', alt: 'RECRUIT.AI logo' }],
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
      { url: '/icon.png', type: 'image/png', sizes: '512x512' },
    ],
    apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  },
  manifest: '/site.webmanifest',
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
                  "@graph": [
                    {
                      "@type": "Organization",
                      "@id": `${siteUrl}/#organization`,
                      name: "RECRUIT.AI",
                      description,
                      url: siteUrl,
                      logo: `${siteUrl}/icon.png`,
                      sameAs: [
                        "https://github.com/im-shourya",
                        "https://x.com/im_SParashar",
                        "https://www.linkedin.com/in/im-shourya/",
                        "https://www.shouryaparashar.in/",
                      ],
                    },
                    {
                      "@type": "WebSite",
                      name: "RECRUIT.AI",
                      url: siteUrl,
                      publisher: { "@id": `${siteUrl}/#organization` },
                    },
                    {
                      "@type": "SoftwareApplication",
                      name: "RECRUIT.AI",
                      description,
                      url: siteUrl,
                      applicationCategory: "BusinessApplication",
                      operatingSystem: "Web",
                    },
                  ],
                }),
              }}
            />
          </body>
        </html>
  )
}
