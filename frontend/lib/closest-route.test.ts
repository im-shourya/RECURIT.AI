import { describe, expect, it } from 'vitest'

import { closestRoute } from './closest-route'

describe('closestRoute', () => {
  it('fixes small typos', () => {
    expect(closestRoute('/dashbord')).toBe('/dashboard')
    expect(closestRoute('/dashboard/aplicants')).toBe('/dashboard/applicants')
    expect(closestRoute('/Privacy/')).toBe('/privacy')
  })

  it('ignores query strings', () => {
    expect(closestRoute('/dashbord?tab=1')).toBe('/dashboard')
  })

  it('suggests nothing for unrelated paths', () => {
    expect(closestRoute('/blog/hiring-tips-2026')).toBeNull()
    expect(closestRoute('/xyz')).toBeNull()
  })
})
