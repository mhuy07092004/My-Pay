import type { RateSnapshot } from './pay'

export type RateBand = {
  id: string
  name: string
  /** 0 = Sunday … 6 = Saturday */
  days: number[]
  startMinute: number
  endMinute: number
  rateCents: number
}

const DAY = 1440

export function usesCustomBands(rate: RateSnapshot): boolean {
  return Array.isArray(rate.bands) && rate.bands.length > 0
}

export function minuteInBandWindow(startMinute: number, endMinute: number, minuteOfDay: number): boolean {
  if (startMinute === 0 && endMinute >= DAY) return true
  if (startMinute < endMinute) return minuteOfDay >= startMinute && minuteOfDay < endMinute
  if (startMinute > endMinute) return minuteOfDay >= startMinute || minuteOfDay < endMinute
  return false
}

export function bandMatches(band: RateBand, dow: number, minuteOfDay: number): boolean {
  if (!band.days.includes(dow)) return false
  return minuteInBandWindow(band.startMinute, band.endMinute, minuteOfDay)
}

/** Highest-rate band wins when windows overlap. */
export function pickBand(bands: RateBand[], dow: number, minuteOfDay: number): RateBand | null {
  let best: RateBand | null = null
  for (const band of bands) {
    if (!bandMatches(band, dow, minuteOfDay)) continue
    if (!best || band.rateCents > best.rateCents) best = band
  }
  return best
}

export function baseCentsFor(rate: RateSnapshot): number {
  return rate.baseCents ?? rate.weekday
}

/** Default Mon–Fri nights + weekend bands matching the legacy 22:00 / 06:00 engine rules. */
export function defaultBandsFromColumns(
  rate: Pick<RateSnapshot, 'weekday' | 'night1' | 'night2' | 'saturday' | 'sunday'>,
): { baseCents: number; bands: RateBand[] } {
  const monFri = [1, 2, 3, 4, 5]
  return {
    baseCents: rate.weekday,
    bands: [
      {
        id: 'night1',
        name: '22:00–00:00',
        days: monFri,
        startMinute: 22 * 60,
        endMinute: DAY,
        rateCents: rate.night1,
      },
      {
        id: 'night2',
        name: '00:00–06:00',
        days: monFri,
        startMinute: 0,
        endMinute: 6 * 60,
        rateCents: rate.night2,
      },
      {
        id: 'saturday',
        name: 'Saturday',
        days: [6],
        startMinute: 0,
        endMinute: DAY,
        rateCents: rate.saturday,
      },
      {
        id: 'sunday',
        name: 'Sunday',
        days: [0],
        startMinute: 0,
        endMinute: DAY,
        rateCents: rate.sunday,
      },
    ],
  }
}

export function minutesToHhmm(minute: number): string {
  const h = Math.floor(minute / 60) % 24
  const m = minute % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function bandTimeLabel(band: RateBand): string {
  if (band.startMinute === 0 && band.endMinute >= DAY) return ''
  const end =
    band.endMinute >= DAY ? '24:00' : minutesToHhmm(band.endMinute)
  return `${minutesToHhmm(band.startMinute)}–${end}`
}