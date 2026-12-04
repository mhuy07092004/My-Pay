import type { ActualMinutesDto, RateSnapshot } from '@my-pay/engine'

export type PayCycle = 'weekly' | 'fortnightly'

export type ShiftPart = {
  checkIn: string
  checkOut: string
  breakMinutes: number
  /** Job (rate) id. */
  rateId: string
  publicHoliday?: boolean
  /** Minutes at the end of the shift paid at overtime rates. */
  overtimeMinutes?: number
  /** Rates frozen when the shift was saved. Absent for unsaved shifts. */
  rateSnapshot?: RateSnapshot
}

export type Shift = ShiftPart & {
  /** Optional second shift on the same day (e.g. morning + afternoon). */
  second?: ShiftPart
}

/** Earlier start first, then earlier finish. */
export function compareStart(a: ShiftPart, b: ShiftPart): number {
  return a.checkIn.localeCompare(b.checkIn) || a.checkOut.localeCompare(b.checkOut)
}

export type DateRange = {
  start: Date
  end: Date
}

export const MAX_RANGE_DAYS = 14

export type Period = {
  id: string
  jobId: string
  /** ISO date YYYY-MM-DD */
  start: string
  /** ISO date YYYY-MM-DD */
  end: string
  /** ISO date the employer pays this period. */
  paymentDate: string
  shifts: Record<string, Shift>
  /** Net amount received, in dollars. */
  actual?: number
  actualGrossCents?: number
  actualPaygCents?: number
  /** Minutes per hour kind from the real payslip. */
  actualMinutes?: ActualMinutesDto
  /** Absent only on the marketing sample data. */
  payCycle?: PayCycle
  /** Server-computed totals in dollars (saved periods only). `minutes` is worked time. */
  totals?: { income: number; tax: number; net: number; minutes: number }
}

/** Days in a period for each pay cycle (weekly 7, fortnightly 14). */
export const CYCLE_DAYS: Record<PayCycle, number> = { weekly: 7, fortnightly: 14 }

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function periodRange(period: Pick<Period, 'start' | 'end'>): DateRange {
  return { start: parseIsoDate(period.start), end: parseIsoDate(period.end) }
}

export function rangesOverlap(a: DateRange, b: DateRange): boolean {
  return !(a.end < b.start || a.start > b.end)
}

/** Flat-rate helpers: only for the marketing sample data (real pay uses the engine). */
export function periodTotals(
  period: Period,
  hourlyRateOf: (rateId: string) => number,
  taxRate: number,
) {
  const income = Object.values(period.shifts).reduce(
    (sum, shift) => sum + calcTotalPay(shift, hourlyRateOf),
    0,
  )
  const tax = income * taxRate
  return { income, tax, afterTax: income - tax }
}

export type PeriodGroup = { key: string; month: Date; periods: Period[] }

/** Groups by month of the start date, newest first. */
export function groupPeriodsByMonth(periods: Period[]): PeriodGroup[] {
  const sorted = [...periods].sort((a, b) => b.start.localeCompare(a.start))
  const groups: PeriodGroup[] = []
  for (const period of sorted) {
    const key = period.start.slice(0, 7)
    const last = groups[groups.length - 1]
    if (last && last.key === key) {
      last.periods.push(period)
    } else {
      const d = parseIsoDate(period.start)
      groups.push({
        key,
        month: new Date(d.getFullYear(), d.getMonth(), 1),
        periods: [period],
      })
    }
  }
  return groups
}

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

export function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}

export function diffDays(from: Date, to: Date): number {
  const ms = startOfDay(to).getTime() - startOfDay(from).getTime()
  return Math.round(ms / 86_400_000)
}

export function toIsoDate(date: Date): string {
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${m}-${d}`
}

export function eachDayInRange({ start, end }: DateRange): Date[] {
  const count = diffDays(start, end) + 1
  return Array.from({ length: Math.max(count, 0) }, (_, i) => addDays(start, i))
}

function timeToMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/** Worked minutes; a check-out earlier than check-in means the shift crosses midnight. */
export function calcShiftMinutes(shift: Pick<Shift, 'checkIn' | 'checkOut' | 'breakMinutes'>): number {
  const inMin = timeToMinutes(shift.checkIn)
  const outMin = timeToMinutes(shift.checkOut)
  if (inMin === null || outMin === null) return 0
  let total = outMin - inMin
  if (total < 0) total += 24 * 60
  return Math.max(total - Math.max(shift.breakMinutes, 0), 0)
}

export function calcShiftPay(
  shift: Pick<Shift, 'checkIn' | 'checkOut' | 'breakMinutes'>,
  hourlyRate: number,
): number {
  return (calcShiftMinutes(shift) / 60) * hourlyRate
}

export function calcTotalPay(
  shift: Shift,
  hourlyRateOf: (rateId: string) => number,
): number {
  const parts = shift.second ? [shift, shift.second] : [shift]
  return parts.reduce(
    (sum, part) => sum + calcShiftPay(part, hourlyRateOf(part.rateId)),
    0,
  )
}

export function formatMoney(amount: number): string {
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

/** Worked minutes as decimal hours, e.g. 330 -> "5.50". */
export function formatHours(minutes: number): string {
  return (minutes / 60).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

export type HoursTone = 'green' | 'yellow' | 'red'

/**
 * Fortnightly: <=48h green, <=76h yellow, above red.
 * Weekly uses half those thresholds (24h / 38h).
 */
export function hoursTone(minutes: number, payCycle: PayCycle = 'fortnightly'): HoursTone {
  const hours = minutes / 60
  const yellowAt = payCycle === 'weekly' ? 24 : 48
  const redAt = payCycle === 'weekly' ? 38 : 76
  if (hours <= yellowAt) return 'green'
  if (hours <= redAt) return 'yellow'
  return 'red'
}

/** Times, break and rate copied from the latest earlier shift in the period. */
export function recentShiftTemplate(
  iso: string,
  shifts: Record<string, Shift>,
): Pick<ShiftPart, 'checkIn' | 'checkOut' | 'breakMinutes' | 'rateId'> | undefined {
  const dates = Object.keys(shifts)
    .filter((d) => d !== iso && shifts[d])
    .sort()
  if (dates.length === 0) return undefined
  const prior = [...dates].reverse().find((d) => d < iso) ?? dates[dates.length - 1]
  const source = shifts[prior]
  return {
    checkIn: source.checkIn,
    checkOut: source.checkOut,
    breakMinutes: source.breakMinutes,
    rateId: source.rateId,
  }
}

export function formatTime12h(time: string, locale: string): string {
  const minutes = timeToMinutes(time)
  if (minutes === null) return time
  const date = new Date(2000, 0, 1, Math.floor(minutes / 60), minutes % 60)
  return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}
