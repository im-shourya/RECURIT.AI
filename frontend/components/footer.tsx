import Link from 'next/link'
import type { SVGProps } from 'react'
import { Globe } from '@/components/icons'

import { ThemeSwitcher } from '@/components/theme-switcher'
import { version } from '../package.json'

export const REPOSITORY = 'https://github.com/im-shourya/RECURIT.AI'
const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@shouryaparashar.in'

type FooterLink = { label: string; href: string; external?: boolean }

/** Every href here resolves: an existing route, a section id, or a public URL. */
const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '/#features' },
      { label: 'How it works', href: '/how-it-works' },
      { label: 'Hiring drives', href: '/hiring-drives' },
      { label: 'Task submissions', href: '/task-submissions' },
      { label: 'AI interviews', href: '/ai-interviews' },
      { label: 'For organizations', href: '/#for-organizations' },
      { label: 'FAQ', href: '/#faq' },
    ],
  },
  {
    title: 'Account',
    links: [
      { label: 'Create an account', href: '/auth/register' },
      { label: 'Sign in', href: '/auth/login' },
      { label: 'Reset your password', href: '/auth/forgot-password' },
      { label: 'Dashboard', href: '/dashboard' },
    ],
  },
  {
    title: 'For candidates',
    links: [
      { label: 'How applying works', href: '/#for-candidates' },
      { label: 'Contact support', href: `mailto:${SUPPORT_EMAIL}`, external: true },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Source code', href: REPOSITORY, external: true },
      { label: 'Release notes', href: `${REPOSITORY}/releases`, external: true },
      { label: 'Report an issue', href: `${REPOSITORY}/issues`, external: true },
    ],
  },
]

export const LEGAL: FooterLink[] = [
  { label: 'Privacy Policy', href: '/privacy' },
  { label: 'Terms of Service', href: '/terms' },
  { label: 'Cookie Policy', href: '/cookies' },
  { label: 'How AI is used', href: '/ai' },
  { label: 'Sub-processors', href: '/subprocessors' },
  { label: 'Third-party notices', href: '/third-party-notices' },
]

// Filled brand marks (Simple Icons paths, CC0); the icon set only has outlines.
function brandIcon(path: string) {
  return function BrandIcon(props: SVGProps<SVGSVGElement>) {
    return (
      <svg viewBox="0 0 24 24" fill="currentColor" {...props}>
        <path d={path} />
      </svg>
    )
  }
}
const Github = brandIcon('M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12')
const XLogo = brandIcon('M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z')
const Linkedin = brandIcon('M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z')

const SOCIAL = [
  // hover: each brand's own colour (GitHub and X are black, white in dark mode)
  { icon: Github, href: 'https://github.com/im-shourya', label: 'GitHub', hover: 'hover:text-foreground' },
  { icon: XLogo, href: 'https://x.com/im_SParashar/', label: 'X (Twitter)', hover: 'hover:text-foreground' },
  { icon: Linkedin, href: 'https://www.linkedin.com/in/im-shourya/', label: 'LinkedIn', hover: 'hover:text-[#0A66C2]' },
  { icon: Globe, href: 'https://www.shouryaparashar.in/', label: 'Personal website', hover: 'hover:text-link' },
]

function FooterAnchor({ link, className }: { link: FooterLink; className: string }) {
  if (link.external) {
    const isMail = link.href.startsWith('mailto:')
    return (
      <a
        href={link.href}
        className={className}
        {...(isMail ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
      >
        {link.label}
      </a>
    )
  }
  return (
    <Link href={link.href} className={className}>
      {link.label}
    </Link>
  )
}

export function Footer() {
  const linkClass =
    'text-xs text-muted-foreground transition-colors duration-200 hover:text-foreground hover:underline underline-offset-4'

  return (
    <footer className="relative overflow-hidden border-t bg-background" aria-labelledby="footer-heading">
      <h2 id="footer-heading" className="sr-only">
        Footer
      </h2>

      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Brand and directory */}
        <div className="grid gap-10 py-12 lg:grid-cols-[1.2fr_3fr] lg:gap-16 lg:py-16">
          <div>
            <Link href="/" className="text-base font-semibold tracking-tight text-foreground" aria-label="RECRUIT.AI home">
              RECRUIT<span className="text-link">.AI</span>
            </Link>
            <p className="mt-4 max-w-xs text-xs leading-relaxed text-muted-foreground">
              AI-assisted hiring for companies and teams of any size: one apply link,
              project submissions, AI voice interviews and your decision.
            </p>
            <ul className="mt-6 flex gap-1" aria-label="Social links">
              {SOCIAL.map(({ icon: Icon, href, label, hover }) => (
                <li key={label}>
                  <a
                    href={href}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={label}
                    className={`flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary ${hover}`}
                  >
                    <Icon className="size-4" aria-hidden="true" />
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4">
            {COLUMNS.map((column) => (
              <div key={column.title}>
                <h3 className="text-xs font-semibold text-foreground">{column.title}</h3>
                <ul className="mt-4 space-y-3">
                  {column.links.map((link) => (
                    <li key={link.label}>
                      <FooterAnchor link={link} className={linkClass} />
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        {/* Bottom bar: copyright, policies, version and appearance */}
        <div className="flex flex-col gap-4 border-t py-6 text-xs text-foreground/75">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
              <p className="whitespace-nowrap">&copy; 2026 Shourya Parashar. RECRUIT.AI. All rights reserved.</p>
            <div className="flex items-center gap-4 whitespace-nowrap">
              <a
                href={`${REPOSITORY}/releases`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono transition-colors hover:text-foreground"
              >
                v{version}
              </a>
              <span>
                Made by{' '}
                <a
                  href="https://shouryaparashar.in"
                  target="_blank"
                  rel="me noopener noreferrer"
                  className="text-foreground hover:underline underline-offset-4"
                >
                  Shourya Parashar
                </a>
              </span>
              <ThemeSwitcher />
          </div>
          </div>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {LEGAL.map((link) => (
              <li key={link.label} className="whitespace-nowrap">
                <FooterAnchor link={link} className="transition-colors hover:text-foreground" />
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* The wordmark sinks into the page edge. */}
      <p
        aria-hidden
        className="pointer-events-none select-none -mb-[0.22em] text-center text-[clamp(4rem,18vw,16rem)] font-semibold leading-none tracking-[-0.06em] bg-gradient-to-b from-foreground/[0.09] to-transparent bg-clip-text text-transparent"
      >
        RECRUIT.AI
      </p>
    </footer>
  )
}
