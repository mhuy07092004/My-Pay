import type { PayCycle, Period } from './timesheet'
import { addDays, diffDays, parseIsoDate, toIsoDate } from './timesheet'

export type DebtInterval = 'weekly' | 'fortnightly' | 'monthly'

export type DebtRecord = {
  id: string
  name: string
  totalCents: number
  installments: number
  remaining: number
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
  installments: number
  amountCents: number
  sectionColor?: string | null
}

export type DebtTableRow =
  | { kind: 'upcoming'; paymentDate: string; jobName: string; netCents: number }
  | { kind: 'debt'; occurrence: DebtOccurrence }
  | { kind: 'remaining'; amountCents: number }

export type DebtTableResult = {
  upcomingPayday: string
  nextPayday: string
  rows: DebtTableRow[]
  paidInWindow: DebtOccurrence[]
  debtTotalCents: number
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

export function installmentCents(debt: Pick<DebtRecord, 'totalCents' | 'installments'>, n: number): number {
  const { totalCents, installments } = debt
  if (n < 1 || n > installments) return 0
  const base = Math.floor(totalCents / installments)
  const remainder = totalCents - base * installments
  if (n === installments) return base + remainder
  return base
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
  const anchor = parseIsoDate(debt.nextDueDate)
  if (k === 0) return debt.nextDueDate
  if (debt.interval === 'weekly') return toIsoDate(addDays(anchor, k * 7))
  if (debt.interval === 'fortnightly') return toIsoDate(addDays(anchor, k * 14))
  return toIsoDate(addMonthsClamped(anchor, k))
}

/** First payment date for a debt whose stored next due is the current remaining anchor. */
export function startDateFromDebt(
  debt: Pick<DebtRecord, 'installments' | 'remaining' | 'interval' | 'nextDueDate'>,
): string {
  const paidBefore = debt.installments - debt.remaining
  if (paidBefore <= 0) return debt.nextDueDate
  const anchor = parseIsoDate(debt.nextDueDate)
  if (debt.interval === 'weekly') return toIsoDate(addDays(anchor, -paidBefore * 7))
  if (debt.interval === 'fortnightly') return toIsoDate(addDays(anchor, -paidBefore * 14))
  return toIsoDate(addMonthsClamped(anchor, -paidBefore))
}

export function scheduleFromStart(input: {
  totalCents: number
  installments: number
  interval: DebtInterval
  startDate: string
}): DebtRecord {
  return {
    id: '',
    name: '',
    totalCents: input.totalCents,
    installments: input.installments,
    remaining: input.installments,
    interval: input.interval,
    nextDueDate: input.startDate,
  }
}

function installmentNumber(debt: DebtRecord, k: number): number {
  return debt.installments - debt.remaining + k + 1
}

function paidSet(debt: DebtRecord): Set<number> {
  return new Set(debt.paidInstallments ?? [])
}

/** Remaining installments with due >= today, excluding user-marked paid. */
export function activeInstallmentIndices(debt: DebtRecord, todayIso: string): number[] {
  const today = parseIsoDate(todayIso)
  const paid = paidSet(debt)
  const out: number[] = []
  for (let k = 0; k < debt.remaining; k++) {
    const inst = installmentNumber(debt, k)
    if (paid.has(inst)) continue
    if (parseIsoDate(dueDateForInstallment(debt, k)) >= today) out.push(k)
  }
  return out
}

export function debtTotalLeftCents(debt: DebtRecord, todayIso: string): number {
  let sum = 0
  for (const k of activeInstallmentIndices(debt, todayIso)) {
    sum += installmentCents(debt, installmentNumber(debt, k))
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
        return (
          activeInstallmentIndices(a, todayIso).length -
          activeInstallmentIndices(b, todayIso).length
        )
      case 'remainingDesc':
        return (
          activeInstallmentIndices(b, todayIso).length -
          activeInstallmentIndices(a, todayIso).length
        )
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
    amountCents: installmentCents(debt, inst),
    sectionColor: debt.sectionColor,
  }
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
  for (let k = 0; k < debt.remaining; k++) {
    const inst = installmentNumber(debt, k)
    if (!paid.has(inst)) continue
    const due = parseIsoDate(dueDateForInstallment(debt, k))
    if (due < from || due >= to) continue
    list.push(occurrenceAt(debt, k))
  }
  return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))
}

export function occurrencesInRange(
  debt: DebtRecord,
  fromInclusive: string,
  toExclusive: string,
  todayIso: string,
): DebtOccurrence[] {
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

export function estimatedNetCents(
  periods: Period[],
  jobId: string,
  paymentDate: string,
): number {
  const period = periods.find((p) => p.jobId === jobId && p.paymentDate === paymentDate)
  if (!period?.totals) return 0
  return Math.round(period.totals.net * 100)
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

  const deduct: DebtOccurrence[] = []
  const paidInWindow: DebtOccurrence[] = []
  for (const debt of debts) {
    deduct.push(...occurrencesInRange(debt, upcomingPayday, nextPay, todayIso))
    paidInWindow.push(...paidOccurrencesInRange(debt, upcomingPayday, nextPay))
  }
  deduct.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))
  paidInWindow.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.name.localeCompare(b.name))

  const debtTotalCents = deduct.reduce((sum, row) => sum + row.amountCents, 0)
  const remainingCents = netCents - debtTotalCents

  const rows: DebtTableRow[] = [
    { kind: 'upcoming', paymentDate: upcomingPayday, jobName, netCents },
    ...deduct.map((occurrence) => ({ kind: 'debt' as const, occurrence })),
    { kind: 'remaining', amountCents: remainingCents },
  ]

  return {
    upcomingPayday,
    nextPayday: nextPay,
    rows,
    paidInWindow,
    debtTotalCents,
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
  totalCents: number
  installments: number
  interval: DebtInterval
  startDate: string
  todayIso: string
}): DebtSummary {
  const installments = Math.max(1, Math.floor(input.installments))
  const debt = scheduleFromStart({
    totalCents: input.totalCents,
    installments,
    interval: input.interval,
    startDate: input.startDate,
  })
  const active = activeInstallmentIndices(debt, input.todayIso)
  const alreadyPaidCount = installments - active.length
  let totalLeftCents = 0
  for (const k of active) {
    totalLeftCents += installmentCents(debt, k + 1)
  }
  const nextK = active[0]
  const nextPaymentDate =
    nextK !== undefined ? dueDateForInstallment(debt, nextK) : dueDateForInstallment(debt, installments - 1)
  const perInstallmentCents =
    nextK !== undefined ? installmentCents(debt, nextK + 1) : installmentCents(debt, installments)
  return {
    perInstallmentCents,
    totalLeftCents,
    installmentsLeft: active.length,
    alreadyPaidCount,
    nextPaymentDate,
    lastPaymentDate: dueDateForInstallment(debt, installments - 1),
  }
}

/** Installments already settled by date, plus those paid before tracking. */
export function completedInstallmentCount(debt: DebtRecord, todayIso: string): number {
  return debt.installments - activeInstallmentIndices(debt, todayIso).length
}

export function isDebtComplete(debt: DebtRecord, todayIso: string): boolean {
  return activeInstallmentIndices(debt, todayIso).length === 0
}