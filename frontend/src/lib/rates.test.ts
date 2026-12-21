import { describe, expect, it } from 'vitest'
import { findBandOverlaps, hasBandOverlaps, type RateBandForm } from './rates'

function band(
  id: string,
  days: number[],
  startMinute: number,
  endMinute: number,
  name = id,
): RateBandForm {
  return { id, name, days, startMinute, endMinute, rate: 20 }
}

describe('findBandOverlaps', () => {
  it('flags Wed 22:00–24:00 vs 09:00–23:00', () => {
    const bands = [
      band('a', [3], 22 * 60, 24 * 60, 'Late'),
      band('b', [3], 9 * 60, 23 * 60, 'Long'),
    ]
    const index = findBandOverlaps(bands)
    expect(index.get('a')).toEqual([
      { otherBandId: 'b', otherBandName: 'Long', days: [3] },
    ])
    expect(index.get('b')?.[0]?.otherBandId).toBe('a')
    expect(hasBandOverlaps(bands)).toBe(true)
  })

  it('allows adjacent windows on the same day', () => {
    const bands = [
      band('a', [3], 18 * 60, 22 * 60),
      band('b', [3], 22 * 60, 24 * 60),
    ]
    expect(findBandOverlaps(bands).size).toBe(0)
    expect(hasBandOverlaps(bands)).toBe(false)
  })

  it('ignores overlaps on different weekdays', () => {
    const bands = [
      band('a', [3], 9 * 60, 23 * 60),
      band('b', [4], 9 * 60, 23 * 60),
    ]
    expect(hasBandOverlaps(bands)).toBe(false)
  })

  it('detects overnight band overlap on shared days', () => {
    const bands = [
      band('night', [1, 2, 3, 4, 5], 22 * 60, 6 * 60, 'Night'),
      band('morning', [3], 5 * 60, 7 * 60, 'Early'),
    ]
    const index = findBandOverlaps(bands)
    expect(index.get('morning')?.[0]?.days).toContain(3)
    expect(index.get('night')?.some((c) => c.otherBandId === 'morning')).toBe(true)
  })

  it('links three overlapping bands to each other', () => {
    const bands = [
      band('a', [2], 18 * 60, 22 * 60),
      band('b', [2], 19 * 60, 21 * 60),
      band('c', [2], 20 * 60, 23 * 60),
    ]
    const index = findBandOverlaps(bands)
    expect(index.get('a')?.map((c) => c.otherBandId).sort()).toEqual(['b', 'c'])
    expect(index.get('b')?.map((c) => c.otherBandId).sort()).toEqual(['a', 'c'])
    expect(index.get('c')?.map((c) => c.otherBandId).sort()).toEqual(['a', 'b'])
  })

  it('skips bands with no days selected', () => {
    const bands = [band('a', [], 9 * 60, 17 * 60), band('b', [3], 9 * 60, 17 * 60)]
    expect(hasBandOverlaps(bands)).toBe(false)
  })
})