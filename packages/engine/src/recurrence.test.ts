import { describe, expect, it } from 'vitest'
import {
  CADENCE_FORTNIGHTLY,
  CADENCE_MONTHLY,
  CADENCE_WEEKLY,
  firstIndexOnOrAfter,
  nthDue,
  occurrencesBetween,
  type Cadence,
} from './recurrence'

describe('nthDue', () => {
  it('steps weekly and fortnightly', () => {
    expect(nthDue('2027-01-01', CADENCE_WEEKLY, 0)).toBe('2027-01-01')
    expect(nthDue('2027-01-01', CADENCE_WEEKLY, 2)).toBe('2027-01-15')
    expect(nthDue('2027-01-01', CADENCE_FORTNIGHTLY, 1)).toBe('2027-01-15')
  })

  it('clamps Jan 31 plus one month to Feb 28', () => {
    expect(nthDue('2026-01-31', CADENCE_MONTHLY, 1)).toBe('2026-02-28')
    expect(nthDue('2026-01-31', CADENCE_MONTHLY, 2)).toBe('2026-03-31')
  })

  it('supports custom every-N days', () => {
    const cadence: Cadence = { every: 10, unit: 'day' }
    expect(nthDue('2026-12-01', cadence, 3)).toBe('2026-12-31')
  })
})

describe('firstIndexOnOrAfter', () => {
  it('returns 0 when anchor is on or after target', () => {
    expect(firstIndexOnOrAfter('2027-01-15', CADENCE_WEEKLY, '2027-01-10')).toBe(0)
    expect(firstIndexOnOrAfter('2027-01-10', CADENCE_WEEKLY, '2027-01-10')).toBe(0)
  })

  it('jumps to the correct weekly index', () => {
    expect(firstIndexOnOrAfter('2027-01-01', CADENCE_WEEKLY, '2027-01-08')).toBe(1)
    expect(firstIndexOnOrAfter('2027-01-01', CADENCE_WEEKLY, '2027-01-15')).toBe(2)
  })
})

describe('occurrencesBetween', () => {
  it('lists two weekly hits in a fortnight pay window', () => {
    const hits = occurrencesBetween('2027-01-01', CADENCE_WEEKLY, '2027-01-01', '2027-01-15')
    expect(hits).toEqual(['2027-01-01', '2027-01-08'])
  })

  it('is empty when range ends before first due', () => {
    expect(occurrencesBetween('2027-02-01', CADENCE_MONTHLY, '2027-01-01', '2027-01-15')).toEqual([])
  })
})