import type { RateSnapshot } from './pay'
import type { PeriodInput, PeriodShift } from './period'
import type { PayCycle } from './tax'

/** One saved shift, before pay is calculated. */
export type ShiftDto = {
  date: string
  part: 1 | 2
  jobId: string
  checkIn: string
  checkOut: string
  breakMinutes: number
  publicHoliday: boolean
  overtimeMinutes: number
  rate: RateSnapshot
}

export type PeriodTotalsDto = {
  grossCents: number
  taxCents: number
  netCents: number
  minutes: number
}

/** Minutes per line kind (fixed kinds or band ids) from a real payslip. */
export type ActualMinutesDto = Partial<Record<string, number>> | null

/** A pay period as stored. Totals are not part of this shape. */
export type RawPeriodDto = {
  id: string
  jobId: string
  startDate: string
  endDate: string
  paymentDate: string
  payCycle: Extract<PayCycle, 'weekly' | 'fortnightly'>
  actualCents: number | null
  actualGrossCents?: number | null
  actualPaygCents?: number | null
  actualMinutes: ActualMinutesDto
  shifts: ShiftDto[]
}

/** Maps a stored period onto the engine input. Server and browser share this. */
export function periodInputFromDto(
  dto: Pick<RawPeriodDto, 'startDate' | 'endDate' | 'paymentDate' | 'payCycle' | 'shifts'>,
): PeriodInput {
  const shifts: PeriodShift[] = dto.shifts.map((shift) => ({
    date: shift.date,
    part: shift.part,
    jobId: shift.jobId,
    checkIn: shift.checkIn,
    checkOut: shift.checkOut,
    breakMinutes: shift.breakMinutes,
    publicHoliday: shift.publicHoliday,
    overtimeMinutes: shift.overtimeMinutes,
    rate: shift.rate,
  }))
  return {
    startDate: dto.startDate,
    endDate: dto.endDate,
    paymentDate: dto.paymentDate,
    payCycle: dto.payCycle,
    shifts,
  }
}
