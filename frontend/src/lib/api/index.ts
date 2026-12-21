import type {
  CoeffSet,
  MedicareVariation,
  PeriodTotalsDto,
  PublicHoliday,
  RateSnapshot,
  RawPeriodDto,
  Residency,
} from '@my-pay/engine'
import { jobBodyFromRate, savedRateFromJob, type JobDto, type SavedRate } from '../rates'
import type { Shift } from '../timesheet'
import { api } from './client'

export { ApiError } from './client'

/* ------------------------------------------------------------------ profile */
export const AU_STATES = ['NSW', 'VIC', 'QLD', 'SA', 'WA', 'TAS', 'ACT', 'NT'] as const
export type AuState = (typeof AU_STATES)[number]

export type YearStart = 'calendar' | 'financial'

export type Profile = {
  firstName: string
  lastName: string
  email: string
  state: AuState
  yearStart: YearStart
}

export async function getProfile(): Promise<Profile> {
  return (await api<{ profile: Profile }>('/me')).profile
}

export async function updateProfile(
  body: Pick<Profile, 'firstName' | 'lastName' | 'state' | 'yearStart'>,
): Promise<Profile> {
  return (await api<{ profile: Profile }>('/me', { method: 'PATCH', body })).profile
}

export async function getHolidays(): Promise<PublicHoliday[]> {
  return (await api<{ holidays: PublicHoliday[] }>('/holidays')).holidays
}

export type BootstrapResponse = {
  profile: Profile
  taxProfile: TaxProfileDto
  jobs: JobDto[]
  holidays: PublicHoliday[]
  coeffSets: CoeffSet[]
  periods: PeriodPayload[]
}

/** Stored period plus the server totals from a write, when the server sent them. */
export type PeriodPayload = RawPeriodDto & { totals?: PeriodTotalsDto }

export async function getBootstrap(): Promise<BootstrapResponse> {
  return api<BootstrapResponse>('/bootstrap')
}

export type TaxProfileDto = {
  residency: Residency
  studyLoan: boolean
  annualOffsetCents: number
  medicareVariation: MedicareVariation
}

export const DEFAULT_TAX_PROFILE_DTO: TaxProfileDto = {
  residency: 'resident',
  studyLoan: false,
  annualOffsetCents: 0,
  medicareVariation: 'none',
}

export async function getTaxProfile(): Promise<TaxProfileDto> {
  return (await api<{ taxProfile: TaxProfileDto }>('/tax-profile')).taxProfile
}

export async function saveTaxProfile(body: TaxProfileDto): Promise<TaxProfileDto> {
  return (await api<{ taxProfile: TaxProfileDto }>('/tax-profile', { method: 'PUT', body })).taxProfile
}

export async function getRules(): Promise<CoeffSet[]> {
  return (await api<{ coeffSets: CoeffSet[] }>('/rules')).coeffSets
}

/* --------------------------------------------------------------------- jobs */
export async function listJobs(includeArchived = false): Promise<SavedRate[]> {
  const query = includeArchived ? '?archived=1' : ''
  return (await api<{ jobs: JobDto[] }>(`/jobs${query}`)).jobs.map(savedRateFromJob)
}

export async function createJob(rate: Omit<SavedRate, 'id'>): Promise<SavedRate> {
  const { job } = await api<{ job: JobDto }>('/jobs', { method: 'POST', body: jobBodyFromRate(rate) })
  return savedRateFromJob(job)
}

export async function updateJob(rate: SavedRate): Promise<SavedRate> {
  const { job } = await api<{ job: JobDto }>(`/jobs/${rate.id}`, {
    method: 'PATCH',
    body: jobBodyFromRate(rate),
  })
  return savedRateFromJob(job)
}

export async function deleteJob(id: string): Promise<void> {
  await api(`/jobs/${id}`, { method: 'DELETE' })
}

export async function setPrimaryJob(id: string): Promise<SavedRate> {
  const { job } = await api<{ job: JobDto }>(`/jobs/${id}/primary`, { method: 'PUT' })
  return savedRateFromJob(job)
}

export async function getAwardRate(
  award: string,
  status: string,
  level: string,
  age: number,
): Promise<SavedRate['pay']> {
  const { rate } = await api<{ rate: RateSnapshot }>(
    `/award-rates?award=${award}&status=${status}&level=${level}&age=${age}`,
  )
  const pay = savedRateFromJob({
    id: '',
    name: '',
    kind: 'preset',
    status,
    level,
    age: String(age),
    claimsTaxFreeThreshold: false,
    payCycle: 'fortnightly',
    scheduleStart: '',
    payDate: '',
    rate,
  }).pay
  // Awards with no published penalty for a window come back as 0: leave that window at the ordinary rate.
  return { ...pay, bands: pay.bands.filter((band) => band.rate > 0) }
}

/* ------------------------------------------------------------------ periods */
function shiftPayload(shift: Shift) {
  const parts = shift.second ? [shift, shift.second] : [shift]
  return parts.map((p) => ({
    jobId: p.rateId,
    checkIn: p.checkIn,
    checkOut: p.checkOut,
    breakMinutes: p.breakMinutes,
    publicHoliday: p.publicHoliday ?? false,
    overtimeMinutes: p.overtimeMinutes ?? 0,
  }))
}

export type SaveDayResult = { periods: PeriodPayload[]; deleted: string[] }

export async function saveDay(isoDate: string, shift: Shift | null): Promise<SaveDayResult> {
  return api<SaveDayResult>(`/days/${isoDate}`, {
    method: 'PUT',
    body: { shifts: shift ? shiftPayload(shift) : [] },
  })
}

/** PATCH: omit a field to keep it, send null to clear it. */
export type PayslipInput = Partial<Pick<RawPeriodDto,
  'actualCents' | 'actualGrossCents' | 'actualPaygCents' | 'actualMinutes'
>>

export async function savePayslip(periodId: string, input: PayslipInput): Promise<PeriodPayload> {
  const { period } = await api<{ period: PeriodPayload }>(`/periods/${periodId}`, {
    method: 'PATCH',
    body: input,
  })
  return period
}

/* ------------------------------------------------------------------ savings */
type SavingDto = {
  id: string
  name: string
  priceCents: number
  note?: string
  createdAt: string
}

export type Saving = {
  id: string
  name: string
  price: number
  note?: string
  createdAt: string
}

function savingFromDto(dto: SavingDto): Saving {
  return {
    id: dto.id,
    name: dto.name,
    price: dto.priceCents / 100,
    note: dto.note,
    createdAt: dto.createdAt,
  }
}

export async function listSavings(): Promise<Saving[]> {
  const { savings } = await api<{ savings: SavingDto[] }>('/savings')
  return savings.map(savingFromDto)
}

export async function createSaving(body: {
  name: string
  price: number
  note?: string
}): Promise<Saving> {
  const { saving } = await api<{ saving: SavingDto }>('/savings', {
    method: 'POST',
    body: {
      name: body.name,
      priceCents: Math.round(body.price * 100),
      note: body.note,
    },
  })
  return savingFromDto(saving)
}

export async function updateSaving(
  id: string,
  body: { name: string; price: number; note?: string },
): Promise<Saving> {
  const { saving } = await api<{ saving: SavingDto }>(`/savings/${id}`, {
    method: 'PATCH',
    body: {
      name: body.name,
      priceCents: Math.round(body.price * 100),
      note: body.note,
    },
  })
  return savingFromDto(saving)
}

export async function deleteSaving(id: string): Promise<void> {
  await api(`/savings/${id}`, { method: 'DELETE' })
}

/* --------------------------------------------------------------------- debts */
export type DebtSection = {
  name: string
  color: string
}

export type DebtKind = 'installment' | 'ongoing' | 'rent'
export type CadenceUnit = 'day' | 'week' | 'month' | 'year'

export type DebtCadence = {
  every: number
  unit: CadenceUnit
}

type DebtDto = {
  id: string
  name: string
  kind: DebtKind
  totalCents: number | null
  installments: number | null
  remaining: number | null
  amountCents: number | null
  every: number
  unit: CadenceUnit
  interval: 'weekly' | 'fortnightly' | 'monthly'
  nextDueDate: string
  sectionName: string | null
  sectionColor: string | null
  paidInstallments: number[]
  createdAt: string
}

export type Debt = {
  id: string
  name: string
  kind: DebtKind
  total: number | null
  installments: number | null
  remaining: number | null
  amount: number | null
  cadence: DebtCadence
  interval: 'weekly' | 'fortnightly' | 'monthly'
  nextDueDate: string
  section: DebtSection | null
  paidInstallments: number[]
  createdAt: string
}

function debtFromDto(dto: DebtDto): Debt {
  return {
    id: dto.id,
    name: dto.name,
    kind: dto.kind ?? 'installment',
    total: dto.totalCents == null ? null : dto.totalCents / 100,
    installments: dto.installments,
    remaining: dto.remaining,
    amount: dto.amountCents == null ? null : dto.amountCents / 100,
    cadence: { every: dto.every ?? 1, unit: dto.unit ?? 'week' },
    interval: dto.interval,
    nextDueDate: dto.nextDueDate,
    section:
      dto.sectionName && dto.sectionColor
        ? { name: dto.sectionName, color: dto.sectionColor }
        : null,
    paidInstallments: dto.paidInstallments ?? [],
    createdAt: dto.createdAt,
  }
}

function sectionToDto(section: DebtSection | null | undefined) {
  if (!section) return { sectionName: null, sectionColor: null }
  return { sectionName: section.name, sectionColor: section.color }
}

export async function listDebts(): Promise<Debt[]> {
  const { debts } = await api<{ debts: DebtDto[] }>('/debts')
  return debts.map(debtFromDto)
}

export type DebtInput =
  | {
      kind: 'installment'
      name: string
      total: number
      installments: number
      remaining: number
      nextDueDate: string
      cadence?: DebtCadence
      interval?: Debt['interval']
      section: DebtSection | null
    }
  | {
      kind: 'ongoing'
      name: string
      amount: number
      nextDueDate: string
      cadence: DebtCadence
      section: DebtSection | null
    }
  | {
      kind: 'rent'
      amount: number
      nextDueDate: string
      cadence: DebtCadence
    }

function debtBodyFromInput(body: DebtInput) {
  const section = 'section' in body ? sectionToDto(body.section) : { sectionName: null, sectionColor: null }
  if (body.kind === 'installment') {
    return {
      kind: 'installment' as const,
      name: body.name,
      totalCents: Math.round(body.total * 100),
      installments: body.installments,
      remaining: body.remaining,
      nextDueDate: body.nextDueDate,
      cadence: body.cadence,
      interval: body.interval,
      ...section,
    }
  }
  if (body.kind === 'ongoing') {
    return {
      kind: 'ongoing' as const,
      name: body.name,
      amountCents: Math.round(body.amount * 100),
      nextDueDate: body.nextDueDate,
      cadence: body.cadence,
      ...section,
    }
  }
  return {
    kind: 'rent' as const,
    amountCents: Math.round(body.amount * 100),
    nextDueDate: body.nextDueDate,
    cadence: body.cadence,
  }
}

export async function createDebt(body: DebtInput): Promise<Debt> {
  const { debt } = await api<{ debt: DebtDto }>('/debts', {
    method: 'POST',
    body: debtBodyFromInput(body),
  })
  return debtFromDto(debt)
}

export async function updateDebt(id: string, body: DebtInput): Promise<Debt> {
  const { debt } = await api<{ debt: DebtDto }>(`/debts/${id}`, {
    method: 'PATCH',
    body: debtBodyFromInput(body),
  })
  return debtFromDto(debt)
}

export async function deleteDebt(id: string): Promise<void> {
  await api(`/debts/${id}`, { method: 'DELETE' })
}

export async function setDebtInstallmentPaid(
  id: string,
  installment: number,
  paid: boolean,
): Promise<Debt> {
  const { debt } = await api<{ debt: DebtDto }>(`/debts/${id}/paid`, {
    method: 'PUT',
    body: { installment, paid },
  })
  return debtFromDto(debt)
}

/* ---------------------------------------------------------- saving planner */
export type SavingTierMode = 't10' | 't15' | 't20' | 'warm1' | 'warm2' | 'warm3' | 'custom'

export type SavingPlannerState = {
  spendEmaCents: number
  checkins: number
}

export type SavingPlan = {
  payday: string
  mode: SavingTierMode
  customCents: number | null
  leftoverCents: number | null
  checkinOn: string | null
  netCents: number
  fixedCents: number
  savingCents: number
}

export type SavingTier = {
  mode: SavingTierMode
  amountCents: number
  bps: number
}

export async function getSavingPlanner(): Promise<{ state: SavingPlannerState; plans: SavingPlan[] }> {
  return api('/saving-planner')
}

export async function saveSavingPlan(
  payday: string,
  body: { mode: SavingTierMode; customCents?: number | null; netCents: number; fixedCents: number },
): Promise<{ plan: SavingPlan; tiers: SavingTier[]; disposableCents: number }> {
  return api(`/saving-plans/${payday}`, { method: 'PUT', body })
}

export async function submitSavingCheckin(
  payday: string,
  body: {
    mode: SavingTierMode
    customCents?: number | null
    leftoverCents: number
    checkinOn: string
    netCents: number
    fixedCents: number
    periodStart: string
    periodEnd: string
  },
): Promise<{
  state: SavingPlannerState
  plan: SavingPlan | null
  tiers: SavingTier[]
  disposableCents: number
  skipped: boolean
}> {
  return api(`/saving-plans/${payday}/checkin`, { method: 'PUT', body })
}