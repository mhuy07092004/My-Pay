import type { HourKind, PeriodResult } from '@my-pay/engine'
import { SUMMARY_KINDS } from './pay'
import { toCents } from './rates'
import type { Period } from './timesheet'

type ByKind<T> = Partial<Record<HourKind, T>>
const moneyKinds = ['gross', 'payg', 'net'] as const
type MoneyInputs = Record<(typeof moneyKinds)[number], string>

export function estimatedMinutes(estimate: PeriodResult): ByKind<number> {
  const minutes: ByKind<number> = {}
  for (const shift of Object.values(estimate.byShift)) {
    for (const line of shift.lines) {
      minutes[line.kind] = (minutes[line.kind] ?? 0) + line.minutes
    }
  }
  return minutes
}

export function initialPayslipInputs(period: Period) {
  const hours: ByKind<string> = {}
  for (const kind of SUMMARY_KINDS) {
    const minutes = period.actualMinutes?.[kind]
    if (minutes != null) hours[kind] = String(Math.round(minutes / 60 * 100) / 100)
  }
  const money: MoneyInputs = {
    gross: period.actualGrossCents == null ? '' : String(period.actualGrossCents / 100),
    payg: period.actualPaygCents == null ? '' : String(period.actualPaygCents / 100),
    net: period.actual == null ? '' : String(period.actual),
  }
  return { hours, money }
}

function parseMinutes(text: string): number | null {
  const decimal = text.trim().replace(',', '.')
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(decimal)) return null
  const minutes = Math.round(Number(decimal) * 60)
  return Number.isSafeInteger(minutes) ? minutes : null
}

function parseCents(text: string): number | null {
  const decimal = text.trim().replace(',', '.')
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(decimal)) return null
  const [whole, fraction = ''] = decimal.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return cents <= 1_000_000_000 ? cents : null
}

export function reconcileHours(estimated: ByKind<number>, inputs: ByKind<string>) {
  // An own key with an empty string is a visible row, not an entered zero.
  const visible = SUMMARY_KINDS.filter(kind => (estimated[kind] ?? 0) > 0 || inputs[kind] !== undefined)
  const minutes: ByKind<number> = {}
  const rows = visible.map(kind => {
    const text = inputs[kind] ?? ''
    const actual = parseMinutes(text)
    if (actual !== null) minutes[kind] = actual
    const expected = estimated[kind] ?? 0
    return {
      kind, text, expected,
      diff: actual === null ? null : actual - expected,
      invalid: text.trim() !== '' && actual === null,
    }
  })
  const totalEstimated = rows.reduce((sum, row) => sum + row.expected, 0)
  const complete = rows.length > 0 && rows.every(row => row.diff !== null)
  const totalActual = complete ? Object.values(minutes).reduce((sum, n) => sum + n, 0) : null
  return {
    rows,
    hidden: SUMMARY_KINDS.filter(kind => !visible.includes(kind)),
    actualMinutes: Object.keys(minutes).length ? minutes : null,
    totalEstimated,
    totalActual,
    totalDiff: totalActual === null ? null : totalActual - totalEstimated,
  }
}

export function reconcileMoney(period: Period, estimate: PeriodResult, inputs: MoneyInputs) {
  const expected = period.totals ? {
    gross: toCents(period.totals.income), payg: toCents(period.totals.tax), net: toCents(period.totals.net),
  } : {
    gross: estimate.grossCents, payg: estimate.taxCents, net: estimate.netCents,
  }
  const cents = { gross: parseCents(inputs.gross), payg: parseCents(inputs.payg), net: parseCents(inputs.net) }
  return {
    rows: moneyKinds.map(kind => ({
      kind,
      expected: expected[kind],
      diff: cents[kind] === null ? null : cents[kind] - expected[kind],
      invalid: inputs[kind].trim() !== '' && cents[kind] === null,
    })),
    actuals: { actualGrossCents: cents.gross, actualPaygCents: cents.payg, actualCents: cents.net },
  }
}
