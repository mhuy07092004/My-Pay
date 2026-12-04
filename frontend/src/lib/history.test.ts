import { expect, it } from 'vitest'
import { completedPeriods } from './history'
import type { Period } from './timesheet'

it('keeps entered payslips in history after the last shift is removed', () => {
  const empty: Period = {
    id: 'empty', jobId: 'job', start: '2026-11-02', end: '2026-11-08', paymentDate: '2026-11-10', shifts: {},
  }
  const saved = [
    { ...empty, id: 'gross', actualGrossCents: 0 },
    { ...empty, id: 'payg', actualPaygCents: 0 },
    { ...empty, id: 'net', actual: 0 },
    { ...empty, id: 'hours', actualMinutes: { saturday: 0 } },
  ]
  expect(completedPeriods([empty, ...saved], '2026-11-09')).toEqual(saved)
  expect(completedPeriods(saved, '2026-11-08')).toEqual([])
})
