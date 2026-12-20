import { describe, expect, it } from 'vitest'
import {
  buildDebtTable,
  debtSummary,
  dueDateForInstallment,
  followingPayday,
  nextPayday,
  startDateFromDebt,
  installmentCents,
  installmentNumberFromRemaining,
  occurrencesInRange,
  remainingFromInstallmentNumber,
  sortDebts,
  type DebtRecord,
  type SortableDebt,
} from './debt'

const fortnightlySchedule = {
  scheduleStart: '2026-11-24',
  payDate: '2026-12-14',
  payCycle: 'fortnightly' as const,
}

const fortnightCadence = { every: 2, unit: 'week' as const }

function installmentRecord(
  partial: Partial<DebtRecord> & Pick<DebtRecord, 'id' | 'name' | 'nextDueDate'>,
): DebtRecord {
  return {
    kind: 'installment',
    totalCents: partial.totalCents ?? 10_000,
    installments: partial.installments ?? 1,
    remaining: partial.remaining ?? 1,
    amountCents: 0,
    cadence: fortnightCadence,
    interval: 'fortnightly',
    ...partial,
  }
}

describe('installment helpers', () => {
  it('maps installment number and remaining', () => {
    expect(remainingFromInstallmentNumber(4, 2)).toBe(3)
    expect(installmentNumberFromRemaining(4, 3)).toBe(2)
  })

  it('totals left from start date and today', () => {
    const summary = debtSummary({
      kind: 'installment',
      totalCents: 400_00,
      installments: 4,
      cadence: fortnightCadence,
      startDate: '2026-12-06',
      todayIso: '2026-12-20',
    })!
    expect(summary.alreadyPaidCount).toBe(1)
    expect(summary.installmentsLeft).toBe(3)
    expect(summary.totalLeftCents).toBe(300_00)
    expect(summary.nextPaymentDate).toBe('2026-12-20')
    expect(summary.lastPaymentDate).toBe('2027-01-17')
  })
})

describe('startDateFromDebt', () => {
  it('rewinds fortnightly from the stored next due anchor', () => {
    expect(
      startDateFromDebt({
        kind: 'installment',
        installments: 4,
        remaining: 3,
        cadence: fortnightCadence,
        interval: 'fortnightly',
        nextDueDate: '2026-12-20',
      }),
    ).toBe('2026-12-06')
  })
})

describe('installmentCents', () => {
  it('splits evenly and puts remainder on the last installment', () => {
    const debt = { totalCents: 200_001, installments: 4 }
    expect(installmentCents(debt, 1)).toBe(50_000)
    expect(installmentCents(debt, 4)).toBe(50_001)
    expect(installmentCents(debt, 1) * 3 + installmentCents(debt, 4)).toBe(200_001)
  })
})

describe('user example debt', () => {
  const debt = installmentRecord({
    id: 'd1',
    name: 'Item A',
    totalCents: 200_000,
    installments: 4,
    remaining: 2,
    nextDueDate: '2026-12-20',
  })

  it('maps remaining 2 to installments 3 and 4', () => {
    expect(installmentCents(debt, 3)).toBe(50_000)
    expect(dueDateForInstallment(debt, 0)).toBe('2026-12-20')
    expect(dueDateForInstallment(debt, 1)).toBe('2027-01-03')
  })
})

describe('pay window paydays 1 and 14', () => {
  it('includes debt due on the 13th in the pay window ending on the 15th', () => {
    const payday = '2027-01-01'
    const debt = installmentRecord({
      id: 'd',
      name: 'Bill',
      totalCents: 10_000,
      installments: 1,
      remaining: 1,
      nextDueDate: '2027-01-13',
    })
    const hits = occurrencesInRange(debt, payday, '2027-01-15', '2027-01-01')
    expect(hits).toHaveLength(1)
    expect(hits[0].dueDate).toBe('2027-01-13')
  })
})

describe('weekly debt inside fortnightly pay cycle', () => {
  it('lists two weekly installments in one pay window', () => {
    const debt = installmentRecord({
      id: 'w',
      name: 'Weekly',
      totalCents: 20_000,
      installments: 4,
      remaining: 4,
      cadence: { every: 1, unit: 'week' },
      interval: 'weekly',
      nextDueDate: '2027-01-01',
    })
    const hits = occurrencesInRange(debt, '2027-01-01', '2027-01-15', '2026-12-01')
    expect(hits.map((h) => h.dueDate)).toEqual(['2027-01-01', '2027-01-08'])
  })
})

describe('monthly end of month', () => {
  it('clamps Jan 31 + 1 month to Feb 28', () => {
    const debt = installmentRecord({
      id: 'm',
      name: 'Rent',
      totalCents: 100_000,
      installments: 3,
      remaining: 3,
      cadence: { every: 1, unit: 'month' },
      interval: 'monthly',
      nextDueDate: '2026-01-31',
    })
    expect(dueDateForInstallment(debt, 1)).toBe('2026-02-28')
  })
})

describe('paid instalments', () => {
  it('excludes a marked instalment from the pay window', () => {
    const debt = installmentRecord({
      id: 'd',
      name: 'Bill',
      totalCents: 40_000,
      installments: 4,
      remaining: 4,
      nextDueDate: '2026-12-20',
      paidInstallments: [2],
    })
    const hits = occurrencesInRange(debt, '2026-12-20', '2027-01-15', '2026-12-01')
    expect(hits.some((h) => h.installment === 2)).toBe(false)
    expect(hits.some((h) => h.installment === 1)).toBe(true)
  })
})

describe('sortDebts', () => {
  it('orders by amount left descending', () => {
    const today = '2026-12-10'
    const debts: SortableDebt[] = [
      { ...installmentRecord({ id: 'a', name: 'A', totalCents: 10_000, installments: 2, remaining: 2, nextDueDate: '2026-12-20' }), createdAt: '2026-01-01' },
      { ...installmentRecord({ id: 'b', name: 'B', totalCents: 100_000, installments: 2, remaining: 2, nextDueDate: '2026-12-20' }), createdAt: '2026-01-02' },
    ]
    const sorted = sortDebts(debts, 'amountDesc', today)
    expect(sorted.map((d) => d.id)).toEqual(['b', 'a'])
  })
})

describe('pay cycle window (no double fortnightly charge)', () => {
  const userSchedule = {
    scheduleStart: '2026-11-10',
    payDate: '2026-12-23',
    payCycle: 'fortnightly' as const,
  }
  const todayIso = '2026-12-20'

  it('upcoming payday is the next pay on or after today', () => {
    expect(nextPayday(userSchedule, todayIso)).toBe('2026-12-23')
    expect(followingPayday('2026-12-23', 'fortnightly')).toBe('2027-01-06')
  })

  it('charges only the instalment due on or after upcoming payday in the cycle', () => {
    const debt = installmentRecord({
      id: 'dj',
      name: 'David Jones',
      totalCents: 200_00,
      installments: 4,
      remaining: 4,
      nextDueDate: '2026-12-20',
    })
    const upcoming = nextPayday(userSchedule, todayIso)
    const nextPay = followingPayday(upcoming, userSchedule.payCycle)
    const hits = occurrencesInRange(debt, upcoming, nextPay, todayIso)
    expect(hits.map((h) => h.dueDate)).toEqual(['2027-01-03'])
    expect(hits).toHaveLength(1)
  })
})

describe('buildDebtTable', () => {
  it('subtracts debts from estimated net', () => {
    const table = buildDebtTable({
      jobId: 'j1',
      schedule: fortnightlySchedule,
      jobName: 'Fast food',
      todayIso: '2026-12-10',
      periods: [
        {
          id: 'p1',
          jobId: 'j1',
          start: '2026-12-01',
          end: '2026-12-14',
          paymentDate: '2026-12-14',
          shifts: {},
          totals: { income: 1000, tax: 100, net: 900, minutes: 0 },
        },
      ],
      debts: [
        installmentRecord({
          id: 'd1',
          name: 'Item A',
          totalCents: 50_000,
          installments: 2,
          remaining: 1,
          nextDueDate: '2026-12-20',
        }),
      ],
    })
    expect(table.upcomingPayday).toBe('2026-12-14')
    expect(table.remainingCents).toBe(90_000 - 25_000)
  })

  it('does not add rent rows when rent amount is zero', () => {
    const table = buildDebtTable({
      jobId: 'j1',
      schedule: fortnightlySchedule,
      jobName: 'Fast food',
      todayIso: '2026-12-10',
      periods: [],
      debts: [
        {
          id: 'rent-zero',
          name: 'Rent',
          kind: 'rent',
          totalCents: null,
          installments: null,
          remaining: null,
          amountCents: 0,
          cadence: { every: 1, unit: 'week' },
          interval: 'weekly',
          nextDueDate: '2026-12-14',
        },
        installmentRecord({
          id: 'd1',
          name: 'Only bill',
          totalCents: 10_000,
          installments: 1,
          remaining: 1,
          nextDueDate: '2026-12-14',
        }),
      ],
    })
    const debtRows = table.rows.filter((r) => r.kind === 'debt')
    expect(debtRows.some((r) => r.kind === 'debt' && r.occurrence.kind === 'rent')).toBe(false)
    expect(debtRows).toHaveLength(1)
    expect(debtRows[0].kind === 'debt' && debtRows[0].occurrence.name).toBe('Only bill')
  })

  it('charges a fortnightly debt once per pay cycle when payday is after an earlier due date', () => {
    const schedule = {
      scheduleStart: '2026-11-10',
      payDate: '2026-12-23',
      payCycle: 'fortnightly' as const,
    }
    const todayIso = '2026-12-20'
    const debt = installmentRecord({
      id: 'dj',
      name: 'David Jones',
      totalCents: 200_00,
      installments: 4,
      remaining: 4,
      nextDueDate: '2026-12-20',
    })
    const table = buildDebtTable({
      jobId: 'j1',
      schedule,
      jobName: 'Fast Food',
      todayIso,
      periods: [
        {
          id: 'p1',
          jobId: 'j1',
          start: '2026-12-10',
          end: '2026-12-23',
          paymentDate: '2026-12-23',
          shifts: {},
          totals: { income: 3000, tax: 500, net: 2500, minutes: 0 },
        },
      ],
      debts: [debt],
    })
    expect(table.upcomingPayday).toBe('2026-12-23')
    const hits = table.rows.filter((r) => r.kind === 'debt')
    expect(hits).toHaveLength(1)
    if (hits[0]?.kind === 'debt') {
      expect(hits[0].occurrence.dueDate).toBe('2027-01-03')
      expect(hits[0].occurrence.installment).toBe(2)
    }
  })
})