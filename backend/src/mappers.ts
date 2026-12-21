import type { CoeffSet, CoeffRow, PublicHoliday, RateBand, RateSnapshot, TaxProfile } from '@my-pay/engine'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>

export const RATE_COLUMNS = {
  weekday: 'weekday_cents',
  night1: 'night1_cents',
  night2: 'night2_cents',
  saturday: 'saturday_cents',
  sunday: 'sunday_cents',
  publicHoliday: 'public_holiday_cents',
  otFirst2: 'ot_first2_cents',
  otAfter2: 'ot_after2_cents',
  otSunday: 'ot_sunday_cents',
  otPublicHoliday: 'ot_public_holiday_cents',
} as const

export type RateCents = Omit<RateSnapshot, 'overtimeEnabled'>

function bandsFromRow(row: Row): RateBand[] | undefined {
  const raw = row.rate_bands
  if (!Array.isArray(raw) || raw.length === 0) return undefined
  return raw as RateBand[]
}

export function rateFromRow(row: Row): RateSnapshot {
  const rate = { overtimeEnabled: Boolean(row.overtime_enabled) } as RateSnapshot
  for (const [key, col] of Object.entries(RATE_COLUMNS)) {
    ;(rate as Record<string, unknown>)[key] = Number(row[col] ?? 0)
  }
  if (row.base_cents != null) rate.baseCents = Number(row.base_cents)
  const bands = bandsFromRow(row)
  if (bands) rate.bands = bands
  return rate
}

export function rateToColumns(rate: RateCents): Row {
  const out: Row = {}
  for (const [key, col] of Object.entries(RATE_COLUMNS)) {
    out[col] = rate[key as keyof RateCents]
  }
  return out
}

export type JobDto = {
  id: string
  name: string
  kind: 'preset' | 'custom'
  award: string
  status: string
  level: string
  age: string
  claimsTaxFreeThreshold: boolean
  archived: boolean
  isPrimary: boolean
  payCycle: 'weekly' | 'fortnightly'
  scheduleStart: string
  payDate: string
  rate: RateSnapshot
}

export type SavingDto = {
  id: string
  name: string
  priceCents: number
  note?: string
  createdAt: string
}

export function savingFromRow(row: Row): SavingDto {
  return {
    id: row.id,
    name: row.name,
    priceCents: Number(row.price_cents ?? 0),
    note: row.note ?? undefined,
    createdAt: row.created_at,
  }
}

export type DebtInterval = 'weekly' | 'fortnightly' | 'monthly'
export type DebtKind = 'installment' | 'ongoing' | 'rent'
export type CadenceUnit = 'day' | 'week' | 'month' | 'year'

export type DebtDto = {
  id: string
  name: string
  kind: DebtKind
  totalCents: number | null
  installments: number | null
  remaining: number | null
  amountCents: number | null
  every: number
  unit: CadenceUnit
  interval: DebtInterval
  nextDueDate: string
  sectionName: string | null
  sectionColor: string | null
  paidInstallments: number[]
  createdAt: string
}

export function cadenceToLegacyInterval(cadence: { every: number; unit: CadenceUnit }): DebtInterval {
  if (cadence.unit === 'week' && cadence.every === 1) return 'weekly'
  if (cadence.unit === 'week' && cadence.every === 2) return 'fortnightly'
  if (cadence.unit === 'month' && cadence.every === 1) return 'monthly'
  return 'monthly'
}

function legacyIntervalFromRow(row: Row): DebtInterval {
  if (row.every != null && row.unit != null) {
    return cadenceToLegacyInterval({ every: Number(row.every), unit: row.unit as CadenceUnit })
  }
  return (row.due_interval ?? row.interval ?? 'fortnightly') as DebtInterval
}

function paidInstallmentsFromRow(row: Row): number[] {
  const raw = row.paid_installments
  if (!Array.isArray(raw)) return []
  return raw.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1 && n <= 240)
}

export function debtFromRow(row: Row): DebtDto {
  const kind = (row.kind ?? 'installment') as DebtKind
  const every = Number(row.every ?? 1)
  const unit = (row.unit ?? 'week') as CadenceUnit
  return {
    id: row.id,
    name: row.name,
    kind,
    totalCents: row.total_cents == null ? null : Number(row.total_cents),
    installments: row.installments == null ? null : Number(row.installments),
    remaining: row.remaining == null ? null : Number(row.remaining),
    amountCents: row.amount_cents == null ? null : Number(row.amount_cents),
    every,
    unit,
    interval: legacyIntervalFromRow(row),
    nextDueDate: String(row.next_due_date).slice(0, 10),
    sectionName: row.section_name ?? null,
    sectionColor: row.section_color ?? null,
    paidInstallments: paidInstallmentsFromRow(row),
    createdAt: row.created_at,
  }
}

export function jobFromRow(row: Row): JobDto {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    award: row.award ?? 'MA000003',
    status: row.status,
    level: row.level,
    age: row.age,
    claimsTaxFreeThreshold: Boolean(row.claims_tax_free_threshold),
    archived: row.archived_at != null,
    isPrimary: Boolean(row.is_primary),
    payCycle: row.pay_cycle === 'weekly' ? 'weekly' : 'fortnightly',
    scheduleStart: row.schedule_start ?? '',
    payDate: row.schedule_pay_date ?? '',
    rate: rateFromRow(row),
  }
}

export function taxProfileFromRow(row: Row | null): TaxProfile {
  return {
    residency: row?.residency ?? 'resident',
    studyLoan: Boolean(row?.study_loan),
    annualOffsetCents: Number(row?.annual_offset_cents ?? 0),
    medicareVariation: row?.medicare_variation ?? 'none',
  }
}

export const hhmm = (t: string): string => String(t).slice(0, 5)

export const AU_STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'] as const
export type AuState = (typeof AU_STATES)[number]

export function holidayFromRow(row: Row): PublicHoliday {
  const clock = row.starts_at ? String(row.starts_at).slice(0, 5) : null
  const fromMinute = clock
    ? Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5))
    : null
  return { date: row.holiday_date, name: row.name, fromMinute }
}

function coeffRows(rows: Row[]): CoeffRow[] {
  return [...rows]
    .sort((a, b) => a.seq - b.seq)
    .map((r) => ({ lt: r.lt === null ? null : Number(r.lt), a: String(r.a), b: String(r.b) }))
}

/** Builds engine coefficient sets (one per effective_from) from the rule tables. */
export function buildCoeffSets(withholding: Row[], loans: Row[], offsets: Row[]): CoeffSet[] {
  const dates = new Set<string>(withholding.map((r) => r.effective_from))
  const sets: CoeffSet[] = []
  for (const date of [...dates].sort()) {
    const scales: Record<string, CoeffRow[]> = {}
    for (const scale of new Set(withholding.filter((r) => r.effective_from === date).map((r) => r.scale))) {
      scales[String(scale)] = coeffRows(
        withholding.filter((r) => r.effective_from === date && r.scale === scale),
      )
    }
    const loan = (tbl: string) =>
      coeffRows(loans.filter((r) => r.effective_from === date && r.tbl === tbl))
    const offsetRates = {} as CoeffSet['offsetRates']
    for (const o of offsets.filter((r) => r.effective_from === date)) {
      offsetRates[o.cycle as keyof CoeffSet['offsetRates']] = String(o.rate)
    }
    sets.push({ effectiveFrom: date, scales, loanA: loan('A'), loanB: loan('B'), offsetRates })
  }
  return sets
}
