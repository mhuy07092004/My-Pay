import { FIXED_HOUR_KINDS, type PeriodResult } from '@my-pay/engine'
import { kindDisplayOrder, sortedKindKeys } from './rateLabels'
import { toCents } from './rates'
import type { Period } from './timesheet'

type ByKind<T> = Partial<Record<string, T>>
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

function reconcileKindKeys(estimated: ByKind<number>, inputs: ByKind<string>): string[] {
  const keys = new Set<string>()
  for (const [kind, minutes] of Object.entries(estimated)) {
    if ((minutes ?? 0) > 0) keys.add(kind)
  }
  for (const [kind, text] of Object.entries(inputs)) {
    if (text !== undefined) keys.add(kind)
  }
  return [...keys].sort((a, b) => kindDisplayOrder(a) - kindDisplayOrder(b) || a.localeCompare(b))
}

export function initialPayslipInputs(period: Period) {
  const hours: ByKind<string> = {}
  if (period.actualMinutes) {
    for (const [kind, minutes] of Object.entries(period.actualMinutes)) {
      if (minutes != null) hours[kind] = String(Math.round((minutes / 60) * 100) / 100)
    }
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
  const order = reconcileKindKeys(estimated, inputs)
  const minutes: ByKind<number> = {}
  const rows = order.map((kind) => {
    const text = inputs[kind] ?? ''
    const actual = parseMinutes(text)
    if (actual !== null) minutes[kind] = actual
    const expected = estimated[kind] ?? 0
    return {
      kind,
      text,
      expected,
      diff: actual === null ? null : actual - expected,
      invalid: text.trim() !== '' && actual === null,
    }
  })
  const optionalHidden = (FIXED_HOUR_KINDS as readonly string[]).filter(
    (kind) => !order.includes(kind),
  )
  const totalEstimated = rows.reduce((sum, row) => sum + row.expected, 0)
  const complete = rows.length > 0 && rows.every((row) => row.diff !== null)
  const totalActual = complete
    ? Object.values(minutes).reduce<number>((sum, n) => sum + (n ?? 0), 0)
    : null
  return {
    rows,
    hidden: optionalHidden,
    actualMinutes: Object.keys(minutes).length ? minutes : null,
    totalEstimated,
    totalActual,
    totalDiff: totalActual == null ? null : totalActual - totalEstimated,
  }
}

export function reconcileMoney(period: Period, estimate: PeriodResult, inputs: MoneyInputs) {
  const expected = period.totals
    ? {
        gross: toCents(period.totals.income),
        payg: toCents(period.totals.tax),
        net: toCents(period.totals.net),
      }
    : {
        gross: estimate.grossCents,
        payg: estimate.taxCents,
        net: estimate.netCents,
      }
  const rows = moneyKinds.map((kind) => {
    const text = inputs[kind] ?? ''
    const actual = parseCents(text)
    return {
      kind,
      text,
      expected: expected[kind],
      diff: actual === null ? null : actual - expected[kind],
      invalid: text.trim() !== '' && actual === null,
    }
  })
  const actuals = {
    actualGrossCents: parseCents(inputs.gross),
    actualPaygCents: parseCents(inputs.payg),
    actualCents: parseCents(inputs.net),
  }
  return { rows, actuals }
}

export { sortedKindKeys }