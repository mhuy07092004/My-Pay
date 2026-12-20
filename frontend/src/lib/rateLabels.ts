import type { RateSnapshot } from '@my-pay/engine'
import type { TFunction } from 'i18next'
import { bandLabel, type RateBandForm } from './rates'

const FIXED_KEYS = new Set([
  'base',
  'weekday',
  'night1',
  'night2',
  'saturday',
  'sunday',
  'publicHoliday',
  'otFirst2',
  'otAfter2',
  'otSunday',
  'otPublicHoliday',
])

export function isFixedSummaryKind(kind: string): boolean {
  return FIXED_KEYS.has(kind)
}

export function summaryKindLabel(
  kind: string,
  t: TFunction,
  rate?: RateSnapshot | null,
  bands?: RateBandForm[],
): string {
  if (bands?.length) {
    const local = bands.find((band) => band.id === kind)
    if (local) return bandLabel(local)
  }
  if (rate?.bands?.length) {
    const snap = rate.bands.find((band) => band.id === kind)
    if (snap) return bandLabel(snap)
  }
  const key = kind === 'base' ? 'weekday' : kind
  if (FIXED_KEYS.has(key)) {
    return t(`timesheet.summaryKind.${key}` as 'timesheet.summaryKind.weekday')
  }
  return kind
}

/** Stable row order: ordinary buckets, penalties, overtime. */
export function kindDisplayOrder(kind: string): number {
  if (kind === 'base' || kind === 'weekday') return 0
  if (kind === 'publicHoliday') return 100
  if (kind.startsWith('ot')) return 110
  if (['night1', 'night2', 'saturday', 'sunday'].includes(kind)) return 10
  return 20
}

export function sortedKindKeys(byKind: Partial<Record<string, number>>): string[] {
  return Object.keys(byKind)
    .filter((kind) => (byKind[kind] ?? 0) > 0)
    .sort((a, b) => kindDisplayOrder(a) - kindDisplayOrder(b) || a.localeCompare(b))
}