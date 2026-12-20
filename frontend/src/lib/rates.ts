import {
  bandTimeLabel,
  defaultBandsFromColumns,
  type RateBand,
  type RateSnapshot,
} from '@my-pay/engine'

export type Status = 'fullTime' | 'partTime' | 'casual'

export const STATUS_OPTIONS: Status[] = ['fullTime', 'partTime', 'casual']
export const LEVEL_OPTIONS = ['1', '2', '3'] as const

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

export const PRESET_ID = 'fast-food'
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