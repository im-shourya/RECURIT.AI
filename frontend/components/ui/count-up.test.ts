import { describe, expect, it } from 'vitest'

import { formatCount } from './count-up'

describe('formatCount', () => {
  it('rounds mid-animation values to whole numbers', () => {
    expect(formatCount(41.6)).toBe('42')
    expect(formatCount(0.2)).toBe('0')
  })

  it('groups thousands and appends the suffix', () => {
    expect(formatCount(12480)).toBe('12,480')
    expect(formatCount(64, '%')).toBe('64%')
  })
})
