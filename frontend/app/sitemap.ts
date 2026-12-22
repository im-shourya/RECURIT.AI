import { MetadataRoute } from 'next'

// Fixed, not generated: a date that changes on every request tells crawlers nothing.
// Bump it when the content of these pages changes.
const LAST_UPDATED = new Date('2026-12-22')

const PAGES: { path: string; priority: number }[] = [
  { path: '', priority: 1.0 },
  { path: '/how-it-works', priority: 0.8 },
  { path: '/hiring-drives', priority: 0.8 },
  { path: '/task-submissions', priority: 0.8 },
  { path: '/ai-interviews', priority: 0.8 },
  { path: '/ai', priority: 0.5 },
  { path: '/auth/register', priority: 0.5 },
  { path: '/auth/login', priority: 0.3 },
  { path: '/privacy', priority: 0.3 },
  { path: '/terms', priority: 0.3 },
  { path: '/cookies', priority: 0.3 },
  { path: '/subprocessors', priority: 0.3 },
  { path: '/third-party-notices', priority: 0.3 },
]

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://recruitai.shouryaparashar.in'

  return PAGES.map(({ path, priority }) => ({
    url: `${baseUrl}${path}`,
    lastModified: LAST_UPDATED,
    priority,
  }))
}
