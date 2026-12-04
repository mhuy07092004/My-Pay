import { describe, expect, it } from 'vitest'
import { PAYG_2026_27 } from './index'
import { EMPTY_RATE } from './pay'
import { DEFAULT_TAX_PROFILE } from './period'
import { cycleStart, summarizeRange, type ReportContext, type ReportPeriod } from './report'

const ctx: ReportContext = {
  jobs: [{ id: 'j1', claimsTaxFreeThreshold: true }],
  profile: DEFAULT_TAX_PROFILE,
  coeffSets: [PAYG_2026_27],
  holidays: [],
}

function period(
  id: string,
  shifts: ReportPeriod['shifts'],
  start = shifts[0]?.date ?? '2026-06-28',
  end = shifts[shifts.length - 1]?.date ?? '2026-07-11',
): ReportPeriod {
  return {
    id,
    startDate: start,
    endDate: end,
    paymentDate: end,
    payCycle: 'fortnightly',
    actualCents: null,
    shifts,
  }
}

describe('cycleStart', () => {
  it('calendar year starts 1 January', () => {
    expect(cycleStart('2026-03-15', 'calendar')).toBe('2026-01-01')
  })

  it('financial year starts 1 July in the same calendar year from July', () => {
    expect(cycleStart('2026-08-01', 'financial')).toBe('2026-07-01')
  })

  it('financial year starts previous 1 July before July', () => {
    expect(cycleStart('2026-05-01', 'financial')).toBe('2025-07-01')
  })
})

describe('summarizeRange', () => {
  const rate = { ...EMPTY_RATE, weekday: 3000, saturday: 4000 }

  it('only counts shifts inside the range', () => {
    const periods = [
      period('p1', [
        {
          date: '2026-06-30',
          part: 1,
          jobId: 'j1',
          checkIn: '09:00',
          checkOut: '17:00',
          breakMinutes: 0,
          publicHoliday: false,
          overtimeMinutes: 0,
          rate,
        },
        {
          date: '2026-07-02',
          part: 1,
          jobId: 'j1',
          checkIn: '09:00',
          checkOut: '13:00',
          breakMinutes: 0,
          publicHoliday: false,
          overtimeMinutes: 0,
          rate,
        },
      ]),
    ]
    const juneOnly = summarizeRange(periods, '2026-06-01', '2026-06-30', ctx)
    expect(juneOnly.minutes).toBe(8 * 60)
    expect(juneOnly.grossCents).toBe(8 * 3000)

    const julySlice = summarizeRange(periods, '2026-07-01', '2026-07-31', ctx)
    expect(julySlice.minutes).toBe(4 * 60)
  })

  it('groups minutes by job and hour kind', () => {
    const periods = [
      period(
        'p1',
        [
          {
            date: '2026-11-07',
            part: 1,
            jobId: 'j1',
            checkIn: '09:00',
            checkOut: '13:00',
            breakMinutes: 0,
            publicHoliday: false,
            overtimeMinutes: 0,
            rate: { ...EMPTY_RATE, saturday: 4000 },
          },
        ],
        '2026-11-02',
        '2026-11-08',
      ),
    ]
    const res = summarizeRange(periods, '2026-11-01', '2026-11-30', ctx)
    expect(res.byJob.j1.minutes).toBe(4 * 60)
    expect(res.byJob.j1.byKind.saturday).toBe(4 * 60)
    expect(res.grossCents).toBe(4 * 4000)
  })
})