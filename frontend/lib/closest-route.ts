// Pages worth suggesting from a 404. Token pages (apply, interview…) are never guessable.
export const KNOWN_ROUTES = [
  '/dashboard',
  '/dashboard/drives',
  '/dashboard/applicants',
  '/dashboard/analytics',
  '/dashboard/team',
  '/dashboard/audit',
  '/dashboard/settings',
  '/auth/login',
  '/auth/register',
  '/auth/forgot-password',
  '/privacy',
  '/terms',
  '/cookies',
  '/ai',
  '/subprocessors',
] as const

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[b.length]
}

/** The known page closest to a mistyped path, or null when nothing is near enough to be a typo. */
export function closestRoute(path: string): string | null {
  const clean = path.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '') || '/'
  let best: string | null = null
  let bestScore = Infinity
  for (const route of KNOWN_ROUTES) {
    const d = distance(clean, route)
    if (d < bestScore) [best, bestScore] = [route, d]
  }
  // A typo is a few characters off; anything further is a different page, not a misspelling.
  // Routes are case-sensitive, so "/Privacy" is a real 404 whose answer is "/privacy".
  return best && best !== path && bestScore <= Math.max(2, Math.floor(best.length / 5)) ? best : null
}
