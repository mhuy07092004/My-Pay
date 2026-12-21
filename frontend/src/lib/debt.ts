import {
  cadenceFromLegacyInterval,
  firstIndexOnOrAfter,
  nthDue,
  occurrencesBetween,
  type Cadence,
} from '@my-pay/engine'
import type { PayCycle, Period } from './timesheet'
import { addDays, diffDays, parseIsoDate, toIsoDate } from './timesheet'

export type DebtInterval = 'weekly' | 'fortnightly' | 'monthly'
export type DebtKind = 'installment' | 'ongoing' | 'rent'


export type DebtRecord = {
  id: string
  name: string
  kind: DebtKind
  totalCents: number | null
  installments: number | null
  remaining: number | null
  amountCents: number
  cadence: Cadence
  interval: DebtInterval
  nextDueDate: string
  sectionName?: string | null
  sectionColor?: string | null
  paidInstallments?: number[]
}

export type JobSchedule = {
  scheduleStart: string
  payDate: string
  payCycle: PayCycle
}

export type DebtOccurrence = {
  debtId: string
  name: string
  dueDate: string
  installment: number
  installments: number | null
  amountCents: number
  sectionColor?: string | null
  kind: DebtKind
}

export type DebtDetail = {
  record: DebtRecord
  leftCents: number
  done: number
  totalInstallments: number | null
  complete: boolean
  nextDueDate: string | null
}

export type DebtTableRow =
  | { kind: 'upcoming'; paymentDate: string; jobName: string; netCents: number }
  | { kind: 'debt'; occurrence: DebtOccurrence; detail: DebtDetail }
  | { kind: 'other_toggle'; count: number }
  | { kind: 'other'; detail: DebtDetail }
  | { kind: 'after_fixed'; amountCents: number }
  | { kind: 'remaining'; amountCents: number }

export type DebtTableResult = {
  upcomingPayday: string
  nextPayday: string
  rows: DebtTableRow[]
  paidInWindow: DebtOccurrence[]
  rent: DebtRecord
  otherDebtDetails: DebtDetail[]
  debtTotalCents: number
  fixedCents: number
  netCents: number
  afterFixedCents: number
  remainingCents: number
}

export type DebtSortMode =
  | 'remainingAsc'
  | 'remainingDesc'
  | 'newest'
  | 'oldest'
  | 'amountDesc'
  | 'amountAsc'

export type SortableDebt = DebtRecord & { createdAt: string }

const CYCLE_DAYS: Record<PayCycle, number> = { weekly: 7, fortnightly: 14 }

export function cadenceOf(record: Pick<DebtRecord, 'cadence' | 'interval'>): Cadence {
  if (record.cadence) return record.cadence
  return cadenceFromLegacyInterval(record.interval)
}

export function intervalFromCadence(cadence: Cadence): DebtInterval {
  if (cadence.unit === 'week' && cadence.every === 1) return 'weekly'
  if (cadence.unit === 'week' && cadence.every === 2) return 'fortnightly'
  return 'monthly'
}

export function defaultRentRecord(todayIso: string): DebtRecord {
  return {
    id: '__default_rent__',
    name: 'Rent',
    kind: 'rent',
    totalCents: null,
    installments: null,
    remaining: null,
    amountCents: 0,
    cadence: { every: 1, unit: 'week' },
    interval: 'weekly',
    nextDueDate: todayIso,
  }
}

export function resolveRent(debts: DebtRecord[], todayIso: string): DebtRecord {
  return debts.find((d) => d.kind === 'rent') ?? defaultRentRecord(todayIso)
}

export function installmentCents(
  debt: Pick<DebtRecord, 'totalCents' | 'installments'>,
  n: number,
): number {
  const totalCents = debt.totalCents ?? 0
  const installments = debt.installments ?? 1
  if (n < 1 || n > installments) return 0
  const base = Math.floor(totalCents / installments)
  const remainder = totalCents - base * installments
  if (n === installments) return base + remainder
  return base
}

export function occurrenceCents(debt: DebtRecord, installment: number): number {
  if (debt.kind === 'installment') return installmentCents(debt, installment)
  return debt.amountCents
}

function payOffset(schedule: JobSchedule): number {
  const span = CYCLE_DAYS[schedule.payCycle]
  const start = parseIsoDate(schedule.scheduleStart)
  const pay = parseIsoDate(schedule.payDate)
  return diffDays(start, pay) - (span - 1)
}

function paymentDateForPeriodIndex(schedule: JobSchedule, k: number): string {
  const span = CYCLE_DAYS[schedule.payCycle]
  const start = parseIsoDate(schedule.scheduleStart)
  const periodStart = addDays(start, k * span)
  const periodEnd = addDays(periodStart, span - 1)
  return toIsoDate(addDays(periodEnd, payOffset(schedule)))
}

export function nextPayday(schedule: JobSchedule, todayIso: string): string {
  const today = parseIsoDate(todayIso)
  for (let k = 0; k < 520; k++) {
    const pay = parseIsoDate(paymentDateForPeriodIndex(schedule, k))
    if (pay >= today) return toIsoDate(pay)
  }
  return paymentDateForPeriodIndex(schedule, 519)
}

export function followingPayday(paydayIso: string, payCycle: PayCycle): string {
  return toIsoDate(addDays(parseIsoDate(paydayIso), CYCLE_DAYS[payCycle]))
}

function addMonthsClamped(base: Date, months: number): Date {
  const y = base.getFullYear()
  const m = base.getMonth() + months
  const day = base.getDate()
  const target = new Date(y, m, 1)
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(day, lastDay))
  return target
}

export function dueDateForInstallment(debt: DebtRecord, k: number): string {
  const cadence = cadenceOf(debt)
  return nthDue(debt.nextDueDate, cadence, k)
}

export function startDateFromDebt(
  debt: Pick<DebtRecord, 'kind' | 'installments' | 'remaining' | 'cadence' | 'interval' | 'nextDueDate'>,
): string {
  if (debt.kind !== 'installment' || debt.remaining == null || debt.installments == null) {
    return debt.nextDueDate
  }
  const paidBefore = debt.installments - debt.remaining
  if (paidBefore <= 0) return debt.nextDueDate
  const anchor = parseIsoDate(debt.nextDueDate)
  const cadence = cadenceOf(debt)
  if (cadence.unit === 'day') return toIsoDate(addDays(anchor, -paidBefore * cadence.every))
  if (cadence.unit === 'week') return toIsoDate(addDays(anchor, -paidBefore * cadence.every * 7))
  if (cadence.unit === 'month') return toIsoDate(addMonthsClamped(anchor, -paidBefore * cadence.every))
  return toIsoDate(addMonthsClamped(anchor, -paidBefore * cadence.every * 12))
}

function installmentNumber(debt: DebtRecord, k: number): number {
  if (debt.kind !== 'installment' || debt.installments == null || debt.remaining == null) {
    return k + 1
  }
  return debt.installments - debt.remaining + k + 1
}

function indexForDueDate(debt: DebtRecord, dueIso: string): number {
  const cadence = cadenceOf(debt)
  const k = firstIndexOnOrAfter(debt.nextDueDate, cadence, dueIso)
  return k
}

function paidSet(debt: DebtRecord): Set<number> {
  return new Set(debt.paidInstallments ?? [])
}

export function activeInstallmentIndices(debt: DebtRecord, todayIso: string): number[] {
  const today = parseIsoDate(todayIso)
  const paid = paidSet(debt)
  const out: number[] = []

  if (debt.kind === 'installment' && debt.remaining != null) {
    for (let k = 0; k < debt.remaining; k++) {
      const inst = installmentNumber(debt, k)
      if (paid.has(inst)) continue
      if (parseIsoDate(dueDateForInstallment(debt, k)) >= today) out.push(k)
    }
    return out
  }

  const cadence = cadenceOf(debt)
  let k = firstIndexOnOrAfter(debt.nextDueDate, cadence, todayIso)
  for (let guard = 0; guard < 500; guard++) {
    const due = nthDue(debt.nextDueDate, cadence, k)
    if (parseIsoDate(due) < today) {
      k += 1
      continue
    }
    const inst = k + 1
    if (!paid.has(inst)) out.push(k)
    k += 1
    if (out.length >= 120) break
  }
  return out
}

export function debtTotalLeftCents(debt: DebtRecord, todayIso: string): number {
  let sum = 0
  for (const k of activeInstallmentIndices(debt, todayIso)) {
    sum += occurrenceCents(debt, installmentNumber(debt, k))
  }
  return sum
}

export function sortDebts(debts: SortableDebt[], mode: DebtSortMode, todayIso: string): SortableDebt[] {
  const copy = [...debts]
  copy.sort((a, b) => {
    switch (mode) {
      case 'newest':
        return b.createdAt.localeCompare(a.createdAt)
      case 'oldest':
        return a.createdAt.localeCompare(b.createdAt)
      case 'remainingAsc':
        return activeInstallmentIndices(a, todayIso).length - activeInstallmentIndices(b, todayIso).length
      case 'remainingDesc':
        return activeInstallmentIndices(b, todayIso).length - activeInstallmentIndices(a, todayIso).length
      case 'amountDesc':
        return debtTotalLeftCents(b, todayIso) - debtTotalLeftCents(a, todayIso)
      case 'amountAsc':
        return debtTotalLeftCents(a, todayIso) - debtTotalLeftCents(b, todayIso)
      default:
        return 0
    }
  })
  return copy
}

function occurrenceAt(debt: DebtRecord, k: number): DebtOccurrence {
  const inst = installmentNumber(debt, k)
  return {
    debtId: debt.id,
    name: debt.name,
    dueDate: dueDateForInstallment(debt, k),
    installment: inst,
    installments: debt.installments,
    amountCents: occurrenceCents(debt, inst),
    sectionColor: debt.sectionColor,
    kind: debt.kind,
  }
}

function ongoingOccurrencesInRange(
  debt: DebtRecord,
  fromInclusive: string,
  toExclusive: string,
  todayIso: string,
): DebtOccurrence[] {
  const cadence = cadenceOf(debt)
  const paid = paidSet(debt)
  const dates = occurrencesBetween(debt.nextDueDate, cadence, fromInclusive, toExclusive)
  const list: DebtOccurrence[] = []
  for (const due of dates) {
    if (due < todayIso) continue
    const k = indexForDueDate(debt, due)
    const inst = k + 1
    if (paid.has(inst)) continue
    list.push({ ...occurrenceAt(debt, k), dueDate: due })
  }
  return list
}

export function paidOccurrencesInRange(
  debt: DebtRecord,
  fromInclusive: string,
  toExclusive: string,
): DebtOccurrence[] {
  const paid = paidSet(debt)
  if (paid.size === 0) return []
  const from = parseIsoDate(fromInclusive)
  const to = parseIsoDate(toExclusive)
  const list: DebtOccurrence[] = []

  if (debt.kind === 'installment' && debt.remaining != null) {
    for (let k = 0; k < debt.remaining; k++) {
      const inst = installmentNumber(debt, k)
      if (!paid.has(inst)) continue
      const due = parseIsoDate(dueDateForInstallment(debt, k))
      if (due < from || due >= to) continue
      list.push(occurrenceAt(debt, k))
    }
  } else {
    const cadence = cadenceOf(debt)
    const dates = occurrencesBetween(debt.nextDueDate, cadence, fromInclusive, toExclusive)
    for (const due of dates) {
      const k = indexForDueDate(debt, due)
      const inst = k + 1
      if (!paid.has(inst)) continue
      list.push({ ...occurrenceAt(debt, k), dueDate: due })
    }
  }
  return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))
}

export function occurrencesInRange(
  debt: DebtRecord,
  fromInclusive: string,
  toExclusive: string,
  todayIso: string,
): DebtOccurrence[] {
  if (debt.kind !== 'installment') {
    return ongoingOccurrencesInRange(debt, fromInclusive, toExclusive, todayIso)
  }
  const from = parseIsoDate(fromInclusive)
  const to = parseIsoDate(toExclusive)
  const list: DebtOccurrence[] = []
  for (const k of activeInstallmentIndices(debt, todayIso)) {
    const due = parseIsoDate(dueDateForInstallment(debt, k))
    if (due < from || due >= to) continue
    list.push({ ...occurrenceAt(debt, k), dueDate: toIsoDate(due) })
  }
  return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))
}

export function estimatedNetCents(periods: Period[], jobId: string, paymentDate: string): number {
  const period = periods.find((p) => p.jobId === jobId && p.paymentDate === paymentDate)
  if (!period?.totals) return 0
  return Math.round(period.totals.net * 100)
}

export function debtDetail(record: DebtRecord, todayIso: string): DebtDetail {
  const active = activeInstallmentIndices(record, todayIso)
  const done =
    record.kind === 'installment' && record.installments != null
      ? record.installments - active.length
      : (record.paidInstallments?.length ?? 0)
  const complete = active.length === 0
  const nextDueDate = active.length > 0 ? dueDateForInstallment(record, active[0]) : null
  let leftCents = 0
  for (const k of active) {
    leftCents += occurrenceCents(record, installmentNumber(record, k))
  }
  return {
    record,
    leftCents,
    done,
    totalInstallments: record.installments,
    complete,
    nextDueDate,
  }
}

export function nextDueForOther(record: DebtRecord, todayIso: string): string | null {
  const active = activeInstallmentIndices(record, todayIso)
  if (active.length === 0) return null
  return dueDateForInstallment(record, active[0])
}

export function buildDebtTable(input: {
  jobId: string
  schedule: JobSchedule
  jobName: string
  todayIso: string
  periods: Period[]
  debts: DebtRecord[]
}): DebtTableResult {
  const { jobId, schedule, jobName, todayIso, periods, debts } = input
  const upcomingPayday = nextPayday(schedule, todayIso)
  const nextPay = followingPayday(upcomingPayday, schedule.payCycle)
  const netCents = estimatedNetCents(periods, jobId, upcomingPayday)

  const rent = resolveRent(debts, todayIso)
  const nonRent = debts.filter((d) => d.kind !== 'rent')

  const deduct: DebtOccurrence[] = []
  const paidInWindow: DebtOccurrence[] = []

  const rentHits = occurrencesInRange(rent, upcomingPayday, nextPay, todayIso)
  if (rentHits.length === 0) {
    const nextActive = activeInstallmentIndices(rent, todayIso)[0]
    const inst = nextActive !== undefined ? installmentNumber(rent, nextActive) : 1
    deduct.push({
      debtId: rent.id,
      name: rent.name,
      dueDate:
        nextActive !== undefined
          ? dueDateForInstallment(rent, nextActive)
          : rent.nextDueDate,
      installment: inst,
      installments: null,
      amountCents: 0,
      kind: 'rent',
    })
  } else {
    deduct.push({
      ...rentHits[0],
      amountCents: rentHits.reduce((sum, hit) => sum + hit.amountCents, 0),
    })
  }
  const paidRent = paidOccurrencesInRange(rent, upcomingPayday, nextPay)
  if (paidRent.length > 0) {
    paidInWindow.push({
      ...paidRent[0],
      amountCents: paidRent.reduce((sum, hit) => sum + hit.amountCents, 0),
    })
  }

  for (const debt of nonRent) {
    deduct.push(...occurrencesInRange(debt, upcomingPayday, nextPay, todayIso))
    paidInWindow.push(...paidOccurrencesInRange(debt, upcomingPayday, nextPay))
  }
  deduct.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))
  paidInWindow.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))

  const debtTotalCents = deduct.reduce((sum, row) => sum + row.amountCents, 0)
  const fixedCents = debtTotalCents
  const afterFixedCents = netCents - fixedCents
  const remainingCents = afterFixedCents

  const otherDebtDetails = nonRent
    .map((record) => debtDetail(record, todayIso))
  .filter((detail) => {
      const hasInWindow = deduct.some((o) => o.debtId === detail.record.id)
      return !hasInWindow
    })
    .sort((a, b) => {
      const da = a.nextDueDate ?? '9999-99-99'
      const db = b.nextDueDate ?? '9999-99-99'
      return da.localeCompare(db)
    })

  const rows: DebtTableRow[] = [
    { kind: 'upcoming', paymentDate: upcomingPayday, jobName, netCents },
    ...deduct.map((occurrence) => ({
      kind: 'debt' as const,
      occurrence,
      detail: debtDetail(
        occurrence.debtId === rent.id ? rent : nonRent.find((d) => d.id === occurrence.debtId)!,
        todayIso,
      ),
    })),
    { kind: 'after_fixed', amountCents: afterFixedCents },
    { kind: 'remaining', amountCents: remainingCents },
  ]

  if (otherDebtDetails.length > 0) {
    rows.splice(rows.length - 2, 0, { kind: 'other_toggle', count: otherDebtDetails.length })
  }

  return {
    upcomingPayday,
    nextPayday: nextPay,
    rows,
    paidInWindow,
    rent,
    otherDebtDetails,
    debtTotalCents,
    fixedCents,
    netCents,
    afterFixedCents,
    remainingCents,
  }
}

export function remainingFromInstallmentNumber(installments: number, currentInstallment: number): number {
  const n = Math.min(Math.max(1, Math.floor(currentInstallment)), installments)
  return installments - n + 1
}

export function installmentNumberFromRemaining(installments: number, remaining: number): number {
  return installments - remaining + 1
}

export type DebtSummary = {
  perInstallmentCents: number
  totalLeftCents: number
  installmentsLeft: number
  alreadyPaidCount: number
  nextPaymentDate: string
  lastPaymentDate: string
}

export function debtSummary(input: {
  kind: DebtKind
  totalCents: number
  installments: number
  cadence: Cadence
  startDate: string
  todayIso: string
  amountCents?: number
}): DebtSummary | null {
  if (input.kind === 'ongoing') {
    return {
      perInstallmentCents: input.amountCents ?? 0,
      totalLeftCents: input.amountCents ?? 0,
      installmentsLeft: 1,
      alreadyPaidCount: 0,
      nextPaymentDate: input.startDate,
      lastPaymentDate: input.startDate,
    }
  }
  if (input.kind !== 'installment') return null
  const installments = Math.max(1, Math.floor(input.installments))
  const debt: DebtRecord = {
    id: '',
    name: '',
    kind: 'installment',
    totalCents: input.totalCents,
    installments,
    remaining: installments,
    amountCents: 0,
    cadence: input.cadence,
    interval: 'fortnightly',
    nextDueDate: input.startDate,
  }
  const active = activeInstallmentIndices(debt, input.todayIso)
  const alreadyPaidCount = installments - active.length
  let totalLeftCents = 0
  for (const k of active) {
    totalLeftCents += occurrenceCents(debt, k + 1)
  }
  const nextK = active[0]
  const nextPaymentDate =
    nextK !== undefined ? dueDateForInstallment(debt, nextK) : dueDateForInstallment(debt, installments - 1)
  const perInstallmentCents =
    nextK !== undefined ? occurrenceCents(debt, nextK + 1) : occurrenceCents(debt, installments)
  return {
    perInstallmentCents,
    totalLeftCents,
    installmentsLeft: active.length,
    alreadyPaidCount,
    nextPaymentDate,
    lastPaymentDate: dueDateForInstallment(debt, installments - 1),
  }
}

export function completedInstallmentCount(debt: DebtRecord, todayIso: string): number {
  if (debt.kind === 'installment' && debt.installments != null) {
    return debt.installments - activeInstallmentIndices(debt, todayIso).length
  }
  return debt.paidInstallments?.length ?? 0
}

export function isDebtComplete(debt: DebtRecord, todayIso: string): boolean {
  return activeInstallmentIndices(debt, todayIso).length === 0
}

export function scheduleFromStart(input: {
  kind: DebtKind
  totalCents?: number
  installments?: number
  amountCents: number
  cadence: Cadence
  startDate: string
}): DebtRecord {
  return {
    id: '',
    name: '',
    kind: input.kind,
    totalCents: input.totalCents ?? null,
    installments: input.installments ?? null,
    remaining: input.installments ?? null,
    amountCents: input.amountCents,
    cadence: input.cadence,
    interval: intervalFromCadence(input.cadence),
    nextDueDate: input.startDate,
  }
}