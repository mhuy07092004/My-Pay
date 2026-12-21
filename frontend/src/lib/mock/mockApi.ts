import {
  defaultBandsFromColumns,
  PAYG_2026_27,
  REPORT_RANGES,
  applyCheckin,
  buildIncomeSeries,
  buildReportStats,
  addDaysIso,
  computePeriod,
  disposableCents,
  isValidSchedule,
  periodFor,
  recommendTiers,
  tierAmount,
  type PeriodShift,
  type PublicHoliday,
  type RateSnapshot,
  type ReportPeriod,
  type ReportRange,
  type SavingTierMode,
  type TaxProfile,
} from '@my-pay/engine'
import { ApiError } from '../api/client'
import type { AuState, Profile, TaxProfileDto } from '../api'
import type { JobDto } from '../rates'
import { lookupAward } from './awardRates'
import { currentMockIdentity } from './mockSupabase'
import { readJson, writeJson } from './storage'

const STORE_PREFIX = 'mypay-mock:store:'

const STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'] as const

/** National public holidays shared by every state in the local fixture. */
const HOLIDAYS: PublicHoliday[] = [
  { date: '2026-01-01', name: "New Year's Day", fromMinute: null },
  { date: '2026-01-26', name: 'Australia Day', fromMinute: null },
  { date: '2026-04-03', name: 'Good Friday', fromMinute: null },
  { date: '2026-04-06', name: 'Easter Monday', fromMinute: null },
  { date: '2026-04-25', name: 'Anzac Day', fromMinute: null },
  { date: '2026-12-25', name: 'Christmas Day', fromMinute: null },
  { date: '2026-12-26', name: 'Boxing Day', fromMinute: null },
  { date: '2027-01-01', name: "New Year's Day", fromMinute: null },
  { date: '2027-01-26', name: 'Australia Day', fromMinute: null },
]

type StoredShift = {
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

type StoredPeriod = {
  id: string
  jobId: string
  startDate: string
  endDate: string
  paymentDate: string
  payCycle: 'weekly' | 'fortnightly'
  actualCents: number | null
  actualGrossCents: number | null
  actualPaygCents: number | null
  actualMinutes: Record<string, number> | null
  shifts: StoredShift[]
}

type StoredSaving = {
  id: string
  name: string
  priceCents: number
  note?: string
  createdAt: string
}

type StoredDebt = {
  id: string
  name: string
  kind: 'installment' | 'ongoing' | 'rent'
  totalCents: number | null
  installments: number | null
  remaining: number | null
  amountCents: number | null
  every: number
  unit: 'day' | 'week' | 'month' | 'year'
  interval: 'weekly' | 'fortnightly' | 'monthly'
  nextDueDate: string
  sectionName: string | null
  sectionColor: string | null
  paidInstallments: number[]
  createdAt: string
}

type StoredSavingPlan = {
  payday: string
  mode: string
  customCents: number | null
  leftoverCents: number | null
  checkinOn: string | null
  netCents: number
  fixedCents: number
  savingCents: number
}

type Store = {
  profile: Profile
  tax: TaxProfileDto
  jobs: JobDto[]
  periods: StoredPeriod[]
  savings: StoredSaving[]
  debts: StoredDebt[]
  savingState: { spendEmaCents: number; checkins: number }
  savingPlans: StoredSavingPlan[]
}

type JobBody = {
  name: string
  kind: 'preset' | 'custom'
  award: string
  status: string
  level: string
  age: string
  overtimeEnabled: boolean
  claimsTaxFreeThreshold?: boolean
  payCycle?: 'weekly' | 'fortnightly'
  scheduleStart?: string
  payDate?: string
  rate: Omit<RateSnapshot, 'overtimeEnabled'>
}

const RATE_CENT_KEYS = [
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
] as const

function readBands(value: unknown): RateSnapshot['bands'] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 20) fail(400, 'invalid')
  return value.map((item) => {
    if (!isRecord(item)) fail(400, 'invalid')
    const days = item.days
    if (!Array.isArray(days) || days.length === 0 || days.length > 7) fail(400, 'invalid')
    for (const d of days) {
      if (typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 6) fail(400, 'invalid')
    }
    const startMinute = item.startMinute
    const endMinute = item.endMinute
    const rateCents = item.rateCents
    if (
      typeof item.id !== 'string' ||
      item.id.trim() === '' ||
      item.id.length > 40 ||
      typeof item.name !== 'string' ||
      item.name.trim() === '' ||
      item.name.length > 80 ||
      typeof startMinute !== 'number' ||
      !Number.isInteger(startMinute) ||
      startMinute < 0 ||
      startMinute > 1440 ||
      typeof endMinute !== 'number' ||
      !Number.isInteger(endMinute) ||
      endMinute < 0 ||
      endMinute > 1440 ||
      typeof rateCents !== 'number' ||
      !Number.isInteger(rateCents) ||
      rateCents < 0
    ) {
      fail(400, 'invalid')
    }
    return {
      id: item.id.trim(),
      name: item.name.trim(),
      days: days as number[],
      startMinute,
      endMinute,
      rateCents,
    }
  })
}

function fail(status: number, code: string): never {
  throw new ApiError(status, code)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isState(value: unknown): value is AuState {
  return typeof value === 'string' && (STATES as readonly string[]).includes(value)
}

function awardWithBands(status: 'fullTime' | 'partTime' | 'casual', level: number, age: number) {
  const rate = lookupAward(status, level, age)
  if (!rate) return null
  return { ...rate, ...defaultBandsFromColumns(rate) }
}

function seed(identity: { email: string; firstName: string; lastName: string }): Store {
  const rate = awardWithBands('fullTime', 1, 21)
  if (!rate) fail(500, 'internal')
  const jobId = '00000000-0000-4000-8000-000000000001'
  const shift = (
    date: string,
    checkIn: string,
    checkOut: string,
    breakMinutes: number,
  ): StoredShift => ({
    date,
    part: 1,
    jobId,
    checkIn,
    checkOut,
    breakMinutes,
    publicHoliday: false,
    overtimeMinutes: 0,
    rate,
  })
  return {
    profile: {
      firstName: identity.firstName,
      lastName: identity.lastName,
      email: identity.email,
      state: 'NSW',
      yearStart: 'financial',
    },
    tax: {
      residency: 'resident',
      studyLoan: false,
      annualOffsetCents: 0,
      medicareVariation: 'none',
    },
    jobs: [
      {
        id: jobId,
        name: 'Fast Food',
        kind: 'preset',
        status: 'fullTime',
        level: '1',
        age: '21',
        claimsTaxFreeThreshold: true,
        isPrimary: true,
        archived: false,
        payCycle: 'fortnightly',
        scheduleStart: '2026-10-26',
        payDate: '2026-11-08',
        rate,
      },
    ],
    periods: [
      {
        id: '00000000-0000-4000-8000-000000000002',
        jobId,
        startDate: '2026-10-26',
        endDate: '2026-11-08',
        paymentDate: '2026-11-08',
        payCycle: 'fortnightly',
        actualCents: 82000,
        actualGrossCents: null,
        actualPaygCents: null,
        actualMinutes: null,
        shifts: [
          shift('2026-10-26', '09:00', '17:00', 30),
          shift('2026-10-27', '09:00', '17:00', 30),
          shift('2026-10-31', '10:00', '18:00', 30),
          shift('2026-11-02', '09:00', '15:00', 0),
        ],
      },
    ],
    savings: [],
    debts: [],
    savingState: { spendEmaCents: 0, checkins: 0 },
    savingPlans: [],
  }
}

function storeKey(email: string): string {
  return `${STORE_PREFIX}${email}`
}

function loadStore(identity: { email: string; firstName: string; lastName: string }): Store {
  const stored = readJson<Store>(storeKey(identity.email))
  if (stored?.profile && stored.tax && Array.isArray(stored.jobs) && Array.isArray(stored.periods)) {
    stored.profile.email = identity.email
    migrateStore(stored)
    if (!Array.isArray(stored.savings)) stored.savings = []
    if (!Array.isArray(stored.debts)) stored.debts = []
    return stored
  }
  return seed(identity)
}

function saveStore(email: string, store: Store) {
  writeJson(storeKey(email), store)
}

function taxProfile(store: Store): TaxProfile {
  return {
    residency: store.tax.residency,
    studyLoan: store.tax.studyLoan,
    annualOffsetCents: store.tax.annualOffsetCents,
    medicareVariation: store.tax.medicareVariation,
  }
}

function jobTax(store: Store) {
  return store.jobs.map((job) => ({
    id: job.id,
    claimsTaxFreeThreshold: job.claimsTaxFreeThreshold,
  }))
}

function periodShifts(period: StoredPeriod): PeriodShift[] {
  return period.shifts.map((shift) => ({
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
}

function toPeriodDto(period: StoredPeriod, store: Store) {
  const input = {
    startDate: period.startDate,
    endDate: period.endDate,
    paymentDate: period.paymentDate,
    payCycle: period.payCycle,
    shifts: periodShifts(period),
  }
  const result = computePeriod(input, jobTax(store), taxProfile(store), [PAYG_2026_27], {
    holidays: HOLIDAYS,
  })
  return {
    id: period.id,
    jobId: period.jobId,
    startDate: period.startDate,
    endDate: period.endDate,
    paymentDate: period.paymentDate,
    payCycle: period.payCycle,
    actualCents: period.actualCents,
    actualGrossCents: period.actualGrossCents,
    actualPaygCents: period.actualPaygCents,
    actualMinutes: period.actualMinutes,
    shifts: period.shifts.map((shift) => ({
      date: shift.date,
      part: shift.part,
      jobId: shift.jobId,
      checkIn: shift.checkIn,
      checkOut: shift.checkOut,
      breakMinutes: shift.breakMinutes,
      publicHoliday: shift.publicHoliday,
      overtimeMinutes: shift.overtimeMinutes,
      rate: shift.rate,
    })),
    totals: {
      grossCents: result.grossCents,
      taxCents: result.taxCents,
      netCents: result.netCents,
      minutes: result.minutes,
    },
  }
}

function reportPeriods(store: Store): ReportPeriod[] {
  return store.periods.map((period) => ({
    id: period.id,
    startDate: period.startDate,
    endDate: period.endDate,
    paymentDate: period.paymentDate,
    payCycle: period.payCycle,
    actualCents: period.actualCents,
    shifts: periodShifts(period),
  }))
}

function clockMinutes(time: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

function spanMinutes(checkIn: string, checkOut: string): number {
  const start = clockMinutes(checkIn)
  const end = clockMinutes(checkOut)
  if (start === null || end === null) fail(400, 'invalid')
  const diff = end - start
  return diff > 0 ? diff : diff + 1440
}

function assertNoOverlap(shifts: Array<{ checkIn: string; checkOut: string }>) {
  const ranges = shifts.map((shift) => {
    const start = clockMinutes(shift.checkIn)
    if (start === null) fail(400, 'invalid')
    return [start, start + spanMinutes(shift.checkIn, shift.checkOut)] as const
  })
  for (let i = 0; i < ranges.length; i++) {
    for (let j = i + 1; j < ranges.length; j++) {
      if (ranges[i][0] < ranges[j][1] && ranges[j][0] < ranges[i][1]) fail(400, 'shift_overlap')
    }
  }
}

function readShift(
  store: Store,
  date: string,
  part: 1 | 2,
  value: unknown,
): StoredShift {
  if (!isRecord(value)) fail(400, 'invalid')
  const jobId = value.jobId
  const checkIn = value.checkIn
  const checkOut = value.checkOut
  if (typeof jobId !== 'string' || typeof checkIn !== 'string' || typeof checkOut !== 'string') {
    fail(400, 'invalid')
  }
  const job = store.jobs.find((item) => item.id === jobId)
  if (!job) fail(404, 'not_found')
  const span = spanMinutes(checkIn, checkOut)
  if (span === 0) fail(400, 'invalid')
  const breakMinutes = value.breakMinutes
  const overtimeMinutes = value.overtimeMinutes
  if (typeof breakMinutes !== 'number' || breakMinutes < 0 || breakMinutes >= span) fail(400, 'invalid')
  if (typeof overtimeMinutes !== 'number' || overtimeMinutes < 0) fail(400, 'invalid')
  return {
    date,
    part,
    jobId,
    checkIn,
    checkOut,
    breakMinutes,
    publicHoliday: value.publicHoliday === true,
    overtimeMinutes,
    rate: { ...job.rate },
  }
}

function readDayShifts(store: Store, date: string, value: unknown): StoredShift[] {
  if (!Array.isArray(value) || value.length > 2) fail(400, 'invalid')
  const shifts = value.map((item, index) => readShift(store, date, (index + 1) as 1 | 2, item))
  assertNoOverlap(shifts)
  return shifts
}

function readJobBody(body: unknown): JobBody {
  if (!isRecord(body) || !isRecord(body.rate)) fail(400, 'invalid')
  const rate = {} as JobBody['rate']
  for (const key of RATE_CENT_KEYS) {
    const cents = body.rate[key]
    if (typeof cents !== 'number' || !Number.isInteger(cents) || cents < 0) fail(400, 'invalid')
    rate[key] = cents
  }
  const baseCents = body.rate.baseCents
  if (baseCents !== undefined) {
    if (typeof baseCents !== 'number' || !Number.isInteger(baseCents) || baseCents < 0) fail(400, 'invalid')
    rate.baseCents = baseCents
  }
  rate.bands = readBands(body.rate.bands)
  if (typeof body.name !== 'string' || body.name.trim() === '') fail(400, 'invalid')
  if (body.kind !== 'preset' && body.kind !== 'custom') fail(400, 'invalid')
  if (typeof body.overtimeEnabled !== 'boolean') fail(400, 'invalid')
  return {
    name: body.name.trim(),
    kind: body.kind,
    award: typeof body.award === 'string' ? body.award : 'MA000003',
    status: typeof body.status === 'string' ? body.status : '',
    level: typeof body.level === 'string' ? body.level : '',
    age: typeof body.age === 'string' ? body.age : '',
    overtimeEnabled: body.overtimeEnabled,
    claimsTaxFreeThreshold:
      typeof body.claimsTaxFreeThreshold === 'boolean' ? body.claimsTaxFreeThreshold : undefined,
    payCycle: body.payCycle === 'weekly' || body.payCycle === 'fortnightly' ? body.payCycle : undefined,
    scheduleStart: typeof body.scheduleStart === 'string' ? body.scheduleStart : undefined,
    payDate: typeof body.payDate === 'string' ? body.payDate : undefined,
    rate,
  }
}

function snapshot(body: JobBody): RateSnapshot {
  return { ...body.rate, overtimeEnabled: body.overtimeEnabled }
}

function applyClaim(store: Store, jobId: string, claim: boolean) {
  const job = store.jobs.find((item) => item.id === jobId)
  if (job) job.claimsTaxFreeThreshold = claim
}

function scheduleOf(job: JobDto) {
  return { payCycle: job.payCycle, startDate: job.scheduleStart, payDate: job.payDate }
}

function ensurePeriod(store: Store, job: JobDto, iso: string): StoredPeriod {
  const bounds = periodFor(scheduleOf(job), iso)
  let period = store.periods.find(
    (item) => item.jobId === job.id && item.startDate <= iso && iso <= item.endDate,
  )
  if (!period) {
    period = {
      id: crypto.randomUUID(),
      jobId: job.id,
      startDate: bounds.startDate,
      endDate: bounds.endDate,
      paymentDate: bounds.paymentDate,
      payCycle: job.payCycle,
      actualCents: null,
      actualGrossCents: null,
      actualPaygCents: null,
      actualMinutes: null,
      shifts: [],
    }
    store.periods.push(period)
  }
  return period
}

function hasActuals(period: StoredPeriod): boolean {
  return period.actualCents !== null || period.actualGrossCents !== null ||
    period.actualPaygCents !== null || period.actualMinutes !== null
}

function applySchedule(
  store: Store,
  job: JobDto,
  cycle: 'weekly' | 'fortnightly',
  start: string,
  pay: string,
) {
  const schedule = { payCycle: cycle, startDate: start, payDate: pay }
  if (!isValidSchedule(schedule)) fail(400, 'invalid_schedule')
  if (job.payCycle === cycle && job.scheduleStart === start && job.payDate === pay) return
  const shifts = store.periods.flatMap((period) => (period.jobId === job.id ? period.shifts : []))
  const actuals = store.periods.filter((period) => period.jobId === job.id && hasActuals(period))
  store.periods = store.periods.filter((period) => period.jobId !== job.id)
  job.payCycle = cycle
  job.scheduleStart = start
  job.payDate = pay
  for (const kept of actuals) {
    const bounds = periodFor(schedule, kept.startDate)
    if (bounds.startDate !== kept.startDate || bounds.endDate !== kept.endDate) continue
    store.periods.push({ ...kept, ...bounds, payCycle: cycle, id: crypto.randomUUID(), shifts: [] })
  }
  for (const shift of shifts) {
    const period = ensurePeriod(store, job, shift.date)
    period.shifts.push(shift)
  }
}

function mondayIso(from = new Date()): string {
  const date = new Date(from)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function migrateStore(store: Store) {
  if (!store.profile.yearStart) store.profile.yearStart = 'financial'
  for (const period of store.periods) {
    period.actualCents ??= null
    period.actualGrossCents ??= null
    period.actualPaygCents ??= null
    if (!period.actualMinutes || !Object.keys(period.actualMinutes).length) period.actualMinutes = null
  }
  const legacyCycle = (store.tax as { payCycle?: string }).payCycle === 'weekly' ? 'weekly' : 'fortnightly'
  delete (store.tax as { payCycle?: string }).payCycle
  for (const job of store.jobs) {
    job.isPrimary ??= false
    if (job.payCycle && job.scheduleStart && job.payDate) continue
    const owned = store.periods.filter(
      (period) => period.jobId === job.id || period.shifts.some((shift) => shift.jobId === job.id),
    )
    const latest = [...owned].sort((a, b) => b.startDate.localeCompare(a.startDate))[0]
    const cycle = latest?.payCycle ?? legacyCycle
    job.payCycle = job.payCycle ?? cycle
    job.scheduleStart = job.scheduleStart || latest?.startDate || mondayIso()
    job.payDate = job.payDate || latest?.endDate || addDaysIso(job.scheduleStart, cycle === 'weekly' ? 6 : 13)
  }
  const next: StoredPeriod[] = []
  for (const period of store.periods) {
    if (period.jobId && (period.paymentDate || !period.shifts.length)) {
      period.paymentDate ||= period.endDate
      next.push(period)
      continue
    }
    const byJob = new Map<string, StoredShift[]>()
    for (const shift of period.shifts) {
      const list = byJob.get(shift.jobId) ?? []
      list.push(shift)
      byJob.set(shift.jobId, list)
    }
    if (byJob.size === 0) continue
    const primary = [...byJob.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))[0][0]
    let index = 0
    for (const [jobId, shifts] of byJob) {
      next.push({
        ...period,
        id: index === 0 ? period.id : crypto.randomUUID(),
        jobId,
        paymentDate: period.paymentDate || period.endDate,
        actualCents: jobId === primary ? period.actualCents : null,
        actualGrossCents: jobId === primary ? period.actualGrossCents : null,
        actualPaygCents: jobId === primary ? period.actualPaygCents : null,
        actualMinutes: jobId === primary ? period.actualMinutes : null,
        shifts,
      })
      index += 1
    }
  }
  store.periods = next
  if (!Array.isArray(store.savings)) store.savings = []
  if (!Array.isArray(store.debts)) store.debts = []
  for (const debt of store.debts) {
    debt.sectionName ??= null
    debt.sectionColor ??= null
    if (!Array.isArray(debt.paidInstallments)) debt.paidInstallments = []
    debt.kind ??= 'installment'
    if (debt.every == null) {
      const interval = debt.interval ?? 'fortnightly'
      debt.every = interval === 'weekly' ? 1 : interval === 'fortnightly' ? 2 : 1
      debt.unit = interval === 'monthly' ? 'month' : 'week'
    }
    if (debt.amountCents == null && debt.totalCents != null && debt.installments) {
      debt.amountCents = Math.floor(debt.totalCents / debt.installments)
    }
  }
  store.savingState ??= { spendEmaCents: 0, checkins: 0 }
  store.savingPlans ??= []
  ensureMockPrimary(store)
}

function readSavingBody(body: unknown): { name: string; priceCents: number; note?: string } {
  if (!isRecord(body) || typeof body.name !== 'string') fail(400, 'invalid')
  const name = body.name.trim()
  if (name.length < 1 || name.length > 80) fail(400, 'invalid')
  if (typeof body.priceCents !== 'number' || body.priceCents < 0 || body.priceCents > 100_000_000) {
    fail(400, 'invalid')
  }
  let note: string | undefined
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') fail(400, 'invalid')
    const trimmed = body.note.trim()
    if (trimmed.length > 280) fail(400, 'invalid')
    note = trimmed || undefined
  }
  return { name, priceCents: Math.round(body.priceCents), note }
}

function findSaving(store: Store, id: string): StoredSaving {
  const saving = store.savings.find((item) => item.id === id)
  if (!saving) fail(404, 'not_found')
  return saving
}

function readSection(body: Record<string, unknown>) {
  const sectionName =
    body.sectionName === null || body.sectionName === undefined
      ? null
      : typeof body.sectionName === 'string'
        ? body.sectionName.trim()
        : fail(400, 'invalid')
  const sectionColor =
    body.sectionColor === null || body.sectionColor === undefined
      ? null
      : typeof body.sectionColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(body.sectionColor)
        ? body.sectionColor
        : fail(400, 'invalid')
  if ((sectionName === null) !== (sectionColor === null)) fail(400, 'invalid')
  if (sectionName !== null && (sectionName.length < 1 || sectionName.length > 40)) fail(400, 'invalid')
  return { sectionName, sectionColor }
}

function readCadence(body: Record<string, unknown>) {
  const cadence = body.cadence
  if (isRecord(cadence) && typeof cadence.every === 'number' && typeof cadence.unit === 'string') {
    const every = cadence.every
    const unit = cadence.unit
    if (!Number.isInteger(every) || every < 1 || every > 365) fail(400, 'invalid')
    if (unit !== 'day' && unit !== 'week' && unit !== 'month' && unit !== 'year') fail(400, 'invalid')
    return { every, unit: unit as StoredDebt['unit'] }
  }
  const interval = body.interval
  if (interval === 'weekly') return { every: 1, unit: 'week' as const }
  if (interval === 'fortnightly') return { every: 2, unit: 'week' as const }
  if (interval === 'monthly') return { every: 1, unit: 'month' as const }
  fail(400, 'invalid')
}

function cadenceToInterval(cadence: { every: number; unit: StoredDebt['unit'] }): StoredDebt['interval'] {
  if (cadence.unit === 'week' && cadence.every === 1) return 'weekly'
  if (cadence.unit === 'week' && cadence.every === 2) return 'fortnightly'
  return 'monthly'
}

function readDebtBody(body: unknown): Omit<StoredDebt, 'id' | 'createdAt' | 'paidInstallments'> {
  if (!isRecord(body)) fail(400, 'invalid')
  const kind = body.kind === 'rent' || body.kind === 'ongoing' ? body.kind : 'installment'
  if (typeof body.nextDueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.nextDueDate)) fail(400, 'invalid')
  const cadence = readCadence(body)
  const interval = cadenceToInterval(cadence)
  const { sectionName, sectionColor } = readSection(body)

  if (kind === 'rent') {
    if (typeof body.amountCents !== 'number' || body.amountCents < 0 || body.amountCents > 100_000_000) {
      fail(400, 'invalid')
    }
    return {
      kind: 'rent',
      name: 'Rent',
      totalCents: null,
      installments: null,
      remaining: null,
      amountCents: Math.round(body.amountCents),
      ...cadence,
      interval,
      nextDueDate: body.nextDueDate,
      sectionName,
      sectionColor,
    }
  }

  if (kind === 'ongoing') {
    if (typeof body.name !== 'string') fail(400, 'invalid')
    const name = body.name.trim()
    if (name.length < 1 || name.length > 80) fail(400, 'invalid')
    if (name.toLowerCase() === 'rent') fail(400, 'invalid')
    if (typeof body.amountCents !== 'number' || body.amountCents < 1 || body.amountCents > 100_000_000) {
      fail(400, 'invalid')
    }
    return {
      kind: 'ongoing',
      name,
      totalCents: null,
      installments: null,
      remaining: null,
      amountCents: Math.round(body.amountCents),
      ...cadence,
      interval,
      nextDueDate: body.nextDueDate,
      sectionName,
      sectionColor,
    }
  }

  if (typeof body.name !== 'string') fail(400, 'invalid')
  const name = body.name.trim()
  if (name.length < 1 || name.length > 80) fail(400, 'invalid')
  if (name.toLowerCase() === 'rent') fail(400, 'invalid')
  if (typeof body.totalCents !== 'number' || body.totalCents < 1 || body.totalCents > 100_000_000) {
    fail(400, 'invalid')
  }
  if (
    typeof body.installments !== 'number' ||
    !Number.isInteger(body.installments) ||
    body.installments < 1 ||
    body.installments > 240
  ) {
    fail(400, 'invalid')
  }
  if (
    typeof body.remaining !== 'number' ||
    !Number.isInteger(body.remaining) ||
    body.remaining < 1 ||
    body.remaining > body.installments
  ) {
    fail(400, 'invalid')
  }
  return {
    kind: 'installment',
    name,
    totalCents: Math.round(body.totalCents),
    installments: body.installments,
    remaining: body.remaining,
    amountCents: null,
    ...cadence,
    interval,
    nextDueDate: body.nextDueDate,
    sectionName,
    sectionColor,
  }
}

function todayIsoLocal() {
  return new Date().toISOString().slice(0, 10)
}

function ensureDefaultRent(store: Store) {
  if (!Array.isArray(store.debts)) store.debts = []
  if (store.debts.some((d) => d.kind === 'rent')) return
  const today = todayIsoLocal()
  store.debts.push({
    id: crypto.randomUUID(),
    kind: 'rent',
    name: 'Rent',
    totalCents: null,
    installments: null,
    remaining: null,
    amountCents: 0,
    every: 1,
    unit: 'week',
    interval: 'weekly',
    nextDueDate: today,
    sectionName: null,
    sectionColor: null,
    paidInstallments: [],
    createdAt: new Date().toISOString(),
  })
}

function ensureMockPrimary(store: Store) {
  const active = store.jobs.filter((job) => !job.archived)
  if (active.length === 0) return
  if (active.some((job) => job.isPrimary)) return
  active[0].isPrimary = true
}

function setMockPrimary(store: Store, jobId: string) {
  const job = store.jobs.find((item) => item.id === jobId && !item.archived)
  if (!job) fail(404, 'not_found')
  for (const item of store.jobs) item.isPrimary = item.id === jobId
}

function reassignMockPrimary(store: Store, excludeId: string) {
  const next = store.jobs.find((job) => !job.archived && job.id !== excludeId)
  for (const item of store.jobs) item.isPrimary = false
  if (next) next.isPrimary = true
}

function findDebt(store: Store, id: string): StoredDebt {
  const debt = store.debts.find((item) => item.id === id)
  if (!debt) fail(404, 'not_found')
  return debt
}

function findPeriod(store: Store, id: string): StoredPeriod {
  const period = store.periods.find((item) => item.id === id)
  if (!period) fail(404, 'not_found')
  return period
}

function dispatch(
  store: Store,
  path: string,
  options: { method?: string; body?: unknown },
): unknown {
  const queryAt = path.indexOf('?')
  const pathname = queryAt === -1 ? path : path.slice(0, queryAt)
  const query = new URLSearchParams(queryAt === -1 ? '' : path.slice(queryAt + 1))
  const method = (options.method ?? 'GET').toUpperCase()

  if (pathname === '/me' && method === 'GET') return { profile: store.profile }
  if (pathname === '/me' && method === 'PATCH') {
    const body = options.body
    if (!isRecord(body) || typeof body.firstName !== 'string' || typeof body.lastName !== 'string') {
      fail(400, 'invalid')
    }
    if (!isState(body.state)) fail(400, 'invalid')
  const yearStart =
    body.yearStart === 'calendar' || body.yearStart === 'financial' ? body.yearStart : 'financial'
    store.profile = {
      ...store.profile,
      firstName: body.firstName.trim(),
      lastName: body.lastName.trim(),
      state: body.state,
      yearStart,
    }
    return { profile: store.profile }
  }

  if (pathname === '/tax-profile' && method === 'GET') return { taxProfile: store.tax }
  if (pathname === '/tax-profile' && method === 'PUT') {
    const body = options.body
    if (!isRecord(body)) fail(400, 'invalid')
    if (body.residency !== 'resident' && body.residency !== 'foreign') fail(400, 'invalid')
    if (body.medicareVariation !== 'none' && body.medicareVariation !== 'full' && body.medicareVariation !== 'half') {
      fail(400, 'invalid')
    }
    if (typeof body.studyLoan !== 'boolean') fail(400, 'invalid')
    if (typeof body.annualOffsetCents !== 'number' || body.annualOffsetCents < 0) fail(400, 'invalid')
    store.tax = {
      residency: body.residency,
      studyLoan: body.studyLoan,
      annualOffsetCents: body.annualOffsetCents,
      medicareVariation: body.medicareVariation,
    }
    if (store.tax.residency === 'foreign') {
      for (const job of store.jobs) job.claimsTaxFreeThreshold = false
    }
    return { taxProfile: store.tax }
  }

  if (pathname === '/rules' && method === 'GET') return { coeffSets: [PAYG_2026_27] }
  if (pathname === '/holidays' && method === 'GET') return { holidays: HOLIDAYS }

  if (pathname === '/jobs' && method === 'GET') {
    const jobs = query.get('archived') === '1' ? store.jobs : store.jobs.filter((job) => !job.archived)
    return { jobs }
  }
  if (pathname === '/jobs' && method === 'POST') {
    const body = readJobBody(options.body)
    const job: JobDto = {
      id: crypto.randomUUID(),
      name: body.name,
      kind: body.kind,
      award: body.award,
      status: body.status,
      level: body.level,
      age: body.age,
      claimsTaxFreeThreshold: false,
      isPrimary: false,
      archived: false,
      payCycle: body.payCycle ?? 'fortnightly',
      scheduleStart: body.scheduleStart ?? mondayIso(),
      payDate: body.payDate ?? addDaysIso(body.scheduleStart ?? mondayIso(), body.payCycle === 'weekly' ? 6 : 13),
      rate: snapshot(body),
    }
    store.jobs.push(job)
    if (body.payCycle && body.scheduleStart && body.payDate) {
      applySchedule(store, job, body.payCycle, body.scheduleStart, body.payDate)
    }
    if (body.claimsTaxFreeThreshold) applyClaim(store, job.id, true)
    ensureMockPrimary(store)
    return { job }
  }

  const primaryMatch = /^\/jobs\/([^/]+)\/primary$/.exec(pathname)
  if (primaryMatch && method === 'PUT') {
    setMockPrimary(store, primaryMatch[1])
    const job = store.jobs.find((item) => item.id === primaryMatch[1])
    if (!job) fail(404, 'not_found')
    return { job }
  }

  const jobMatch = /^\/jobs\/([^/]+)$/.exec(pathname)
  if (jobMatch && method === 'PATCH') {
    const job = store.jobs.find((item) => item.id === jobMatch[1])
    if (!job) fail(404, 'not_found')
    const body = readJobBody(options.body)
    job.name = body.name
    job.kind = body.kind
    job.award = body.award
    job.status = body.status
    job.level = body.level
    job.age = body.age
    job.rate = snapshot(body)
    if (body.claimsTaxFreeThreshold !== undefined) applyClaim(store, job.id, body.claimsTaxFreeThreshold)
    if (body.payCycle && body.scheduleStart && body.payDate) {
      applySchedule(store, job, body.payCycle, body.scheduleStart, body.payDate)
    }
    return { job }
  }
  if (jobMatch && method === 'DELETE') {
    const job = store.jobs.find((item) => item.id === jobMatch[1])
    if (!job) fail(404, 'not_found')
    const used = store.periods.some((period) => period.shifts.some((shift) => shift.jobId === job.id))
    const wasPrimary = job.isPrimary
    if (used) {
      job.archived = true
      job.claimsTaxFreeThreshold = false
      job.isPrimary = false
      if (wasPrimary) reassignMockPrimary(store, job.id)
    } else {
      store.jobs = store.jobs.filter((item) => item.id !== job.id)
      if (wasPrimary) reassignMockPrimary(store, job.id)
    }
    return {}
  }

  if (pathname === '/award-rates' && method === 'GET') {
    // Demo mode only ships the Fast Food table.
    if ((query.get('award') ?? 'MA000003') !== 'MA000003') fail(404, 'not_found')
    const status = query.get('status')
    const level = Number(query.get('level'))
    const age = Math.min(Math.max(Number(query.get('age')), 15), 21)
    if (status !== 'fullTime' && status !== 'partTime' && status !== 'casual') fail(400, 'invalid')
    if (!Number.isInteger(level) || level < 1 || level > 3) fail(400, 'invalid')
    const rate = awardWithBands(status, level, age)
    if (!rate) fail(404, 'not_found')
    return { rate }
  }

  if (pathname === '/bootstrap' && method === 'GET') {
    const periods = [...store.periods].sort((a, b) => b.startDate.localeCompare(a.startDate))
    return {
      profile: store.profile,
      taxProfile: store.tax,
      jobs: store.jobs,
      holidays: HOLIDAYS,
      coeffSets: [PAYG_2026_27],
      periods: periods.map((period) => toPeriodDto(period, store)),
    }
  }

  if (pathname === '/periods' && method === 'GET') {
    const periods = [...store.periods].sort((a, b) => b.startDate.localeCompare(a.startDate))
    return { periods: periods.map((period) => toPeriodDto(period, store)) }
  }
  const dayMatch = /^\/days\/(\d{4}-\d{2}-\d{2})$/.exec(pathname)
  if (dayMatch && method === 'PUT') {
    const date = dayMatch[1]
    const body = options.body
    if (!isRecord(body)) fail(400, 'invalid')
    const shifts = readDayShifts(store, date, body.shifts)
    const touched = new Set<string>()
    for (const period of store.periods) {
      if (period.shifts.some((shift) => shift.date === date)) touched.add(period.id)
      period.shifts = period.shifts.filter((shift) => shift.date !== date)
    }
    for (const shift of shifts) {
      const job = store.jobs.find((item) => item.id === shift.jobId)
      if (!job) fail(404, 'not_found')
      const period = ensurePeriod(store, job, date)
      period.shifts.push(shift)
      touched.add(period.id)
    }
    const deleted: string[] = []
    store.periods = store.periods.filter((period) => {
      if (period.shifts.length === 0 && !hasActuals(period)) {
        deleted.push(period.id)
        return false
      }
      return true
    })
    return {
      periods: store.periods.filter((period) => touched.has(period.id)).map((period) => toPeriodDto(period, store)),
      deleted,
    }
  }

  const periodMatch = /^\/periods\/([^/]+)$/.exec(pathname)
  if (periodMatch && method === 'GET') {
    return { period: toPeriodDto(findPeriod(store, periodMatch[1]), store) }
  }
  if (periodMatch && method === 'PATCH') {
    const period = findPeriod(store, periodMatch[1])
    const body = options.body
    if (!isRecord(body)) fail(400, 'invalid')
    for (const key of ['actualCents', 'actualGrossCents', 'actualPaygCents'] as const) {
      const cents = body[key]
      if (cents === undefined) continue
      if (cents !== null &&
        (typeof cents !== 'number' || !Number.isInteger(cents) || cents < 0 || cents > 1_000_000_000)) {
        fail(400, 'invalid')
      }
      period[key] = cents
    }
    if (body.actualMinutes === null) {
      period.actualMinutes = null
    } else if (body.actualMinutes !== undefined) {
      if (!isRecord(body.actualMinutes)) fail(400, 'invalid')
      const next: Record<string, number> = {}
      for (const [key, value] of Object.entries(body.actualMinutes)) {
        if (key.length < 1 || key.length > 40) fail(400, 'invalid')
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
          fail(400, 'invalid')
        }
        next[key] = value
      }
      if (Object.keys(next).length > 30) fail(400, 'invalid')
      period.actualMinutes = Object.keys(next).length > 0 ? next : null
    }
    return { period: toPeriodDto(period, store) }
  }

  if (pathname === '/savings' && method === 'GET') {
    const savings = [...store.savings].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return { savings }
  }
  if (pathname === '/savings' && method === 'POST') {
    const body = readSavingBody(options.body)
    const saving: StoredSaving = {
      id: crypto.randomUUID(),
      name: body.name,
      priceCents: body.priceCents,
      note: body.note,
      createdAt: new Date().toISOString(),
    }
    store.savings.unshift(saving)
    return { saving }
  }

  const savingMatch = /^\/savings\/([^/]+)$/.exec(pathname)
  if (savingMatch && method === 'PATCH') {
    const saving = findSaving(store, savingMatch[1])
    const body = readSavingBody(options.body)
    saving.name = body.name
    saving.priceCents = body.priceCents
    saving.note = body.note
    return { saving }
  }
  if (savingMatch && method === 'DELETE') {
    store.savings = store.savings.filter((item) => item.id !== savingMatch[1])
    return {}
  }

  if (pathname === '/debts' && method === 'GET') {
    ensureDefaultRent(store)
    const debts = [...store.debts].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return { debts }
  }
  if (pathname === '/debts' && method === 'POST') {
    if (isRecord(options.body) && options.body.kind === 'rent') fail(400, 'invalid')
    const body = readDebtBody(options.body)
    const debt: StoredDebt = {
      id: crypto.randomUUID(),
      ...body,
      paidInstallments: [],
      createdAt: new Date().toISOString(),
    }
    store.debts.unshift(debt)
    return { debt }
  }

  const debtPaidMatch = /^\/debts\/([^/]+)\/paid$/.exec(pathname)
  if (debtPaidMatch && method === 'PUT') {
    const debt = findDebt(store, debtPaidMatch[1])
    if (!isRecord(options.body)) fail(400, 'invalid')
    const installment = Number(options.body.installment)
    const paid = options.body.paid
    const maxInst = debt.kind === 'installment' && debt.installments != null ? debt.installments : 50_000
    if (!Number.isInteger(installment) || installment < 1 || installment > maxInst) fail(400, 'invalid')
    if (typeof paid !== 'boolean') fail(400, 'invalid')
    const set = new Set(debt.paidInstallments)
    if (paid) set.add(installment)
    else set.delete(installment)
    debt.paidInstallments = [...set].sort((a, b) => a - b)
    return { debt }
  }

  const debtMatch = /^\/debts\/([^/]+)$/.exec(pathname)
  if (debtMatch && method === 'PATCH') {
    const debt = findDebt(store, debtMatch[1])
    if (debt.kind === 'rent') {
      if (!isRecord(options.body) || options.body.kind !== 'rent') fail(400, 'invalid')
      const patch = readDebtBody(options.body)
      if (patch.kind !== 'rent') fail(400, 'invalid')
      debt.kind = 'rent'
      debt.name = 'Rent'
      debt.amountCents = patch.amountCents
      debt.every = patch.every
      debt.unit = patch.unit
      debt.interval = patch.interval
      debt.nextDueDate = patch.nextDueDate
      debt.totalCents = null
      debt.installments = null
      debt.remaining = null
      debt.sectionName = null
      debt.sectionColor = null
      return { debt }
    }
    const body = readDebtBody(options.body)
    if (body.kind === 'rent') fail(400, 'invalid')
    Object.assign(debt, body)
    if (body.kind === 'installment' && body.installments != null) {
      debt.paidInstallments = debt.paidInstallments.filter((n) => n <= body.installments!)
    }
    return { debt }
  }
  if (debtMatch && method === 'DELETE') {
    const debt = findDebt(store, debtMatch[1])
    if (debt.kind === 'rent') fail(400, 'rent_locked')
    store.debts = store.debts.filter((item) => item.id !== debtMatch[1])
    return {}
  }

  if (pathname === '/saving-planner' && method === 'GET') {
    const plans = [...store.savingPlans].sort((a, b) => b.payday.localeCompare(a.payday)).slice(0, 6)
    return { state: store.savingState, plans }
  }

  const savingPlanMatch = /^\/saving-plans\/([^/]+)$/.exec(pathname)
  if (savingPlanMatch && method === 'PUT') {
    if (!isRecord(options.body) || typeof options.body.mode !== 'string') fail(400, 'invalid')
    const payday = savingPlanMatch[1]
    const mode = options.body.mode as SavingTierMode
    const netCents = Number(options.body.netCents)
    const fixedCents = Number(options.body.fixedCents)
    const customCents =
      options.body.customCents === null || options.body.customCents === undefined
        ? null
        : Number(options.body.customCents)
    if (!Number.isInteger(netCents) || !Number.isInteger(fixedCents)) fail(400, 'invalid')
    const disposable = disposableCents(netCents, fixedCents)
    const savingCents = tierAmount(disposable, mode, store.savingState, customCents ?? undefined)
    const plan: StoredSavingPlan = {
      payday,
      mode,
      customCents: mode === 'custom' ? customCents : null,
      leftoverCents: null,
      checkinOn: null,
      netCents,
      fixedCents,
      savingCents,
    }
    store.savingPlans = store.savingPlans.filter((p) => p.payday !== payday)
    store.savingPlans.push(plan)
    return { plan, tiers: recommendTiers(disposable, store.savingState), disposableCents: disposable }
  }

  const savingCheckinMatch = /^\/saving-plans\/([^/]+)\/checkin$/.exec(pathname)
  if (savingCheckinMatch && method === 'PUT') {
    if (!isRecord(options.body)) fail(400, 'invalid')
    const payday = savingCheckinMatch[1]
    const mode = options.body.mode as SavingTierMode
    const leftoverCents = Number(options.body.leftoverCents)
    const checkinOn = String(options.body.checkinOn)
    const netCents = Number(options.body.netCents)
    const fixedCents = Number(options.body.fixedCents)
    const periodStart = String(options.body.periodStart)
    const periodEnd = String(options.body.periodEnd)
    const customCents =
      options.body.customCents === null || options.body.customCents === undefined
        ? null
        : Number(options.body.customCents)
    const disposable = disposableCents(netCents, fixedCents)
    const savingCents = tierAmount(disposable, mode, store.savingState, customCents ?? undefined)
    const result = applyCheckin({
      state: store.savingState,
      disposableCents: disposable,
      savingCents,
      leftoverCents,
      periodStartIso: periodStart,
      periodEndIso: periodEnd,
      checkinIso: checkinOn,
    })
    if (!result.skipped) store.savingState = result.state
    const plan: StoredSavingPlan = {
      payday,
      mode,
      customCents: mode === 'custom' ? customCents : null,
      leftoverCents,
      checkinOn,
      netCents,
      fixedCents,
      savingCents,
    }
    store.savingPlans = store.savingPlans.filter((p) => p.payday !== payday)
    store.savingPlans.push(plan)
    const nextState = result.skipped ? store.savingState : result.state
    return {
      state: nextState,
      plan,
      tiers: recommendTiers(disposable, nextState),
      disposableCents: disposable,
      skipped: result.skipped,
    }
  }

  if (pathname === '/report' && method === 'GET') {
    const raw = query.get('range') ?? 'year'
    const range: ReportRange = (REPORT_RANGES as readonly string[]).includes(raw) ? (raw as ReportRange) : 'year'
    const today = query.get('today') ?? new Date().toISOString().slice(0, 10)
    const periods = reportPeriods(store)
    const ctx = {
      jobs: jobTax(store),
      profile: taxProfile(store),
      coeffSets: [PAYG_2026_27],
      holidays: HOLIDAYS,
    }
    let grossToDateCents = 0
    for (const period of periods) {
      grossToDateCents += computePeriod(period, ctx.jobs, ctx.profile, ctx.coeffSets, {
        upTo: today,
        holidays: HOLIDAYS,
      }).grossCents
    }
    return {
      series: buildIncomeSeries(periods, range, today, ctx),
      stats: buildReportStats(periods, today, ctx),
      grossToDateCents,
    }
  }

  fail(404, 'not_found')
}

export async function handleMock<T>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const identity = currentMockIdentity()
  if (!identity) fail(401, 'unauthorized')
  const store = loadStore(identity)
  const result = dispatch(store, path, options)
  saveStore(identity.email, store)
  return result as T
}
