import {
  bandTimeLabel,
  defaultBandsFromColumns,
  minuteInBandWindow,
  type RateBand,
  type RateSnapshot,
} from '@my-pay/engine'

export type Status = 'fullTime' | 'partTime' | 'casual'

export const STATUS_OPTIONS: Status[] = ['fullTime', 'partTime', 'casual']
export const LEVEL_OPTIONS = ['1', '2', '3'] as const

export const AWARD_CODES = ['MA000003', 'MA000009', 'MA000119'] as const
export type AwardCode = (typeof AWARD_CODES)[number]
export const DEFAULT_AWARD: AwardCode = 'MA000003'

const HOSPITALITY_LEVELS = ['0', '1', '2', '3', '4', '5', '6'] as const

/** Levels offered per award. '0' = Introductory. */
export const LEVELS_BY_AWARD: Record<AwardCode, readonly string[]> = {
  MA000003: LEVEL_OPTIONS,
  MA000009: HOSPITALITY_LEVELS,
  MA000119: HOSPITALITY_LEVELS,
}

export function isAwardCode(value: unknown): value is AwardCode {
  return typeof value === 'string' && (AWARD_CODES as readonly string[]).includes(value)
}

export type RateBandForm = {
  id: string
  name: string
  days: number[]
  startMinute: number
  endMinute: number
  rate: number
}

export type OvertimePay = {
  first2: number
  after2: number
  sunday: number
  publicHoliday: number
}

export type PayRates = {
  base: number
  bands: RateBandForm[]
  publicHoliday: number
  overtime: OvertimePay
}

export type SavedRate = {
  id: string
  name: string
  pay: PayRates
  overtimeEnabled: boolean
  kind: 'preset' | 'custom'
  award?: string
  status: string
  level: string
  age: string
  claimsTaxFreeThreshold: boolean
  isPrimary?: boolean
  payCycle: PayCycle
  scheduleStart: string
  payDate: string
  archived?: boolean
}

type PayCycle = 'weekly' | 'fortnightly'

export const CUSTOM_ID = 'custom'

export const EMPTY_PAY: PayRates = {
  base: 0,
  bands: [],
  publicHoliday: 0,
  overtime: { first2: 0, after2: 0, sunday: 0, publicHoliday: 0 },
}

export const toCents = (dollars: number) => Math.round(dollars * 100)
export const toDollars = (cents: number) => cents / 100

export function newBandId(): string {
  return `band-${crypto.randomUUID().slice(0, 8)}`
}

export function bandsFromAward(snapshot: RateSnapshot): RateBandForm[] {
  const { bands } = defaultBandsFromColumns(snapshot)
  return bands.map((band) => ({ ...band, rate: toDollars(band.rateCents) }))
}

export function payFromAward(snapshot: RateSnapshot): PayRates {
  return {
    base: toDollars(snapshot.weekday),
    bands: bandsFromAward(snapshot),
    publicHoliday: toDollars(snapshot.publicHoliday),
    overtime: {
      first2: toDollars(snapshot.otFirst2),
      after2: toDollars(snapshot.otAfter2),
      sunday: toDollars(snapshot.otSunday),
      publicHoliday: toDollars(snapshot.otPublicHoliday),
    },
  }
}

function bandFormFromEngine(band: RateBand): RateBandForm {
  return {
    id: band.id,
    name: band.name,
    days: [...band.days],
    startMinute: band.startMinute,
    endMinute: band.endMinute,
    rate: toDollars(band.rateCents),
  }
}

export function payFromSnapshot(r: RateSnapshot): PayRates {
  const bands = r.bands?.length
    ? r.bands.map(bandFormFromEngine)
    : bandsFromAward(r)
  return {
    base: toDollars(r.baseCents ?? r.weekday),
    bands,
    publicHoliday: toDollars(r.publicHoliday),
    overtime: {
      first2: toDollars(r.otFirst2),
      after2: toDollars(r.otAfter2),
      sunday: toDollars(r.otSunday),
      publicHoliday: toDollars(r.otPublicHoliday),
    },
  }
}

/** API job (cents) -> UI rate (dollars). */
export type JobDto = {
  id: string
  name: string
  kind: 'preset' | 'custom'
  award?: string
  status: string
  level: string
  age: string
  claimsTaxFreeThreshold: boolean
  isPrimary?: boolean
  archived?: boolean
  payCycle: 'weekly' | 'fortnightly'
  scheduleStart: string
  payDate: string
  rate: RateSnapshot
}

export function savedRateFromJob(job: JobDto): SavedRate {
  return {
    id: job.id,
    name: job.name,
    pay: payFromSnapshot(job.rate),
    overtimeEnabled: job.rate.overtimeEnabled,
    kind: job.kind,
    award: job.award ?? DEFAULT_AWARD,
    status: job.status,
    level: job.level,
    age: job.age,
    claimsTaxFreeThreshold: job.claimsTaxFreeThreshold,
    isPrimary: job.isPrimary ?? false,
    payCycle: job.payCycle,
    scheduleStart: job.scheduleStart,
    payDate: job.payDate,
    archived: job.archived ?? false,
  }
}

function legacyCentsFromBands(baseCents: number, bands: RateBand[]): Pick<
  RateSnapshot,
  'weekday' | 'night1' | 'night2' | 'saturday' | 'sunday'
> {
  const find = (id: string) => bands.find((band) => band.id === id)?.rateCents ?? baseCents
  return {
    weekday: baseCents,
    night1: find('night1'),
    night2: find('night2'),
    saturday: find('saturday'),
    sunday: find('sunday'),
  }
}

/** UI rate -> engine snapshot (cents). */
export function snapshotFromRate(rate: Pick<SavedRate, 'pay' | 'overtimeEnabled'>): RateSnapshot {
  const baseCents = toCents(rate.pay.base)
  const bands: RateBand[] = rate.pay.bands.map((band) => ({
    id: band.id,
    name: band.name,
    days: band.days,
    startMinute: band.startMinute,
    endMinute: band.endMinute,
    rateCents: toCents(band.rate),
  }))
  const legacy = legacyCentsFromBands(baseCents, bands)
  const { overtime } = rate.pay
  return {
    ...legacy,
    baseCents,
    bands,
    publicHoliday: toCents(rate.pay.publicHoliday),
    otFirst2: toCents(overtime.first2),
    otAfter2: toCents(overtime.after2),
    otSunday: toCents(overtime.sunday),
    otPublicHoliday: toCents(overtime.publicHoliday),
    overtimeEnabled: rate.overtimeEnabled,
  }
}

/** Request body for POST/PATCH /api/jobs. */
export function jobBodyFromRate(rate: Omit<SavedRate, 'id'>) {
  const snapshot = snapshotFromRate(rate)
  const { overtimeEnabled, bands, baseCents, ...cents } = snapshot
  void overtimeEnabled
  return {
    name: rate.name,
    kind: rate.kind,
    award: isAwardCode(rate.award) ? rate.award : DEFAULT_AWARD,
    status: rate.status,
    level: rate.level,
    age: rate.age,
    overtimeEnabled: rate.overtimeEnabled,
    claimsTaxFreeThreshold: rate.claimsTaxFreeThreshold,
    payCycle: rate.payCycle,
    scheduleStart: rate.scheduleStart,
    payDate: rate.payDate,
    rate: { ...cents, baseCents, bands },
  }
}

export function bandLabel(band: Pick<RateBandForm, 'name' | 'startMinute' | 'endMinute'>): string {
  const window = bandTimeLabel(band as RateBand)
  return window ? `${band.name} (${window})` : band.name
}

export type BandOverlapConflict = {
  otherBandId: string
  otherBandName: string
  days: number[]
}

export type BandOverlapIndex = Map<string, BandOverlapConflict[]>

const DAY_MINUTES = 1440

function bandWindowsOverlap(
  a: Pick<RateBandForm, 'startMinute' | 'endMinute'>,
  b: Pick<RateBandForm, 'startMinute' | 'endMinute'>,
): boolean {
  for (let minute = 0; minute < DAY_MINUTES; minute++) {
    if (
      minuteInBandWindow(a.startMinute, a.endMinute, minute) &&
      minuteInBandWindow(b.startMinute, b.endMinute, minute)
    ) {
      return true
    }
  }
  return false
}

function pushOverlap(
  index: BandOverlapIndex,
  bandId: string,
  conflict: BandOverlapConflict,
): void {
  const list = index.get(bandId) ?? []
  const existing = list.find((item) => item.otherBandId === conflict.otherBandId)
  if (existing) {
    const merged = [...new Set([...existing.days, ...conflict.days])].sort((x, y) => x - y)
    existing.days = merged
    return
  }
  list.push(conflict)
  index.set(bandId, list)
}

/** Overlapping time windows on a shared weekday (same rules as pay engine). */
export function findBandOverlaps(bands: RateBandForm[]): BandOverlapIndex {
  const index: BandOverlapIndex = new Map()

  for (let i = 0; i < bands.length; i++) {
    for (let j = i + 1; j < bands.length; j++) {
      const left = bands[i]
      const right = bands[j]
      if (!left.days.length || !right.days.length) continue

      const sharedDays = left.days.filter((dow) => right.days.includes(dow))
      if (!sharedDays.length || !bandWindowsOverlap(left, right)) continue

      pushOverlap(index, left.id, {
        otherBandId: right.id,
        otherBandName: right.name,
        days: sharedDays,
      })
      pushOverlap(index, right.id, {
        otherBandId: left.id,
        otherBandName: left.name,
        days: sharedDays,
      })
    }
  }

  return index
}

export function hasBandOverlaps(bands: RateBandForm[]): boolean {
  return findBandOverlaps(bands).size > 0
}

/** Weekdays where this band overlaps another (for chip highlighting). */
export function overlappingDaysForBand(bandId: string, index: BandOverlapIndex): Set<number> {
  const conflicts = index.get(bandId) ?? []
  const days = new Set<number>()
  for (const conflict of conflicts) {
    for (const dow of conflict.days) days.add(dow)
  }
  return days
}