import { addDaysIso, diffDaysIso, monthIndexOfIso, yearOfIso } from './dates'

export type CadenceUnit = 'day' | 'week' | 'month' | 'year'

export type Cadence = {
  every: number
  unit: CadenceUnit
}

export const CADENCE_WEEKLY: Cadence = { every: 1, unit: 'week' }
export const CADENCE_FORTNIGHTLY: Cadence = { every: 2, unit: 'week' }
export const CADENCE_MONTHLY: Cadence = { every: 1, unit: 'month' }

function parseUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

function formatUtc(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addMonthsClampedUtc(anchorIso: string, months: number): string {
  const base = parseUtc(anchorIso)
  const day = base.getUTCDate()
  const target = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return formatUtc(target)
}

function addYearsClampedUtc(anchorIso: string, years: number): string {
  const base = parseUtc(anchorIso)
  const day = base.getUTCDate()
  const month = base.getUTCMonth()
  const target = new Date(Date.UTC(base.getUTCFullYear() + years, month, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return formatUtc(target)
}

/** Due date of the k-th occurrence (k = 0 is the anchor date). */
export function nthDue(anchorIso: string, cadence: Cadence, k: number): string {
  const { every, unit } = cadence
  if (k <= 0) return anchorIso
  if (unit === 'day') return addDaysIso(anchorIso, k * every)
  if (unit === 'week') return addDaysIso(anchorIso, k * every * 7)
  if (unit === 'month') return addMonthsClampedUtc(anchorIso, k * every)
  return addYearsClampedUtc(anchorIso, k * every)
}

function monthsBetween(fromIso: string, toIso: string): number {
  const fy = yearOfIso(fromIso)
  const fm = monthIndexOfIso(fromIso)
  const ty = yearOfIso(toIso)
  const tm = monthIndexOfIso(toIso)
  return (ty - fy) * 12 + (tm - fm)
}

/** Smallest k such that nthDue(anchor, cadence, k) >= iso (or 0 if anchor >= iso). */
export function firstIndexOnOrAfter(anchorIso: string, cadence: Cadence, iso: string): number {
  if (anchorIso >= iso) return 0

  const { every, unit } = cadence
  if (unit === 'day') {
    const days = diffDaysIso(anchorIso, iso)
    return Math.ceil(days / every)
  }
  if (unit === 'week') {
    const days = diffDaysIso(anchorIso, iso)
    return Math.ceil(days / (every * 7))
  }

  if (unit === 'month') {
    const approx = Math.max(0, Math.floor(monthsBetween(anchorIso, iso) / every))
    let k = approx
    while (nthDue(anchorIso, cadence, k) < iso && k < 10_000) k += 1
    while (k > 0 && nthDue(anchorIso, cadence, k - 1) >= iso) k -= 1
    return k
  }

  const approxYears = Math.max(0, Math.floor((yearOfIso(iso) - yearOfIso(anchorIso)) / every))
  let k = approxYears
  while (nthDue(anchorIso, cadence, k) < iso && k < 10_000) k += 1
  while (k > 0 && nthDue(anchorIso, cadence, k - 1) >= iso) k -= 1
  return k
}

/** Largest k such that nthDue(anchor, cadence, k) < toExclusive. */
export function lastIndexBefore(anchorIso: string, cadence: Cadence, toExclusive: string): number {
  const first = firstIndexOnOrAfter(anchorIso, cadence, toExclusive)
  return first - 1
}

export function occurrencesBetween(
  anchorIso: string,
  cadence: Cadence,
  fromInclusive: string,
  toExclusive: string,
): string[] {
  if (fromInclusive >= toExclusive) return []
  const k0 = firstIndexOnOrAfter(anchorIso, cadence, fromInclusive)
  const k1 = lastIndexBefore(anchorIso, cadence, toExclusive)
  if (k1 < k0) return []
  const out: string[] = []
  for (let k = k0; k <= k1; k++) {
    out.push(nthDue(anchorIso, cadence, k))
  }
  return out
}

export function cadenceFromLegacyInterval(interval: 'weekly' | 'fortnightly' | 'monthly'): Cadence {
  if (interval === 'weekly') return CADENCE_WEEKLY
  if (interval === 'fortnightly') return CADENCE_FORTNIGHTLY
  return CADENCE_MONTHLY
}