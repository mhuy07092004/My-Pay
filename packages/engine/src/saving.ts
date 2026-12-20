import { addDaysIso, diffDaysIso } from './dates'
import { paydaysBetween, periodFor, type PaySchedule } from './schedule'

export type SavingTierMode = 't10' | 't15' | 't20' | 'warm1' | 'warm2' | 'warm3' | 'custom'

export type SavingState = {
  spendEmaCents: number
  checkins: number
}

export type SavingTier = {
  mode: SavingTierMode
  amountCents: number
  bps: number
}

const COLD_BPS = [1000, 1500, 2000] as const
const WARM_FRACTIONS = [0.5, 0.75, 1.0] as const
const MIN_BPS = 500
const MAX_BPS = 4000
const EMA_NEW_WEIGHT = 0.4
const SPEND_BUFFER = 1.1
const EXTRAPOLATE_CAP = 4

export function disposableCents(netCents: number, fixedCents: number): number {
  return Math.max(0, netCents - fixedCents)
}

export function amountFromBps(disposable: number, bps: number): number {
  if (disposable <= 0) return 0
  return Math.round((disposable * bps) / 10_000)
}

export function bpsFromAmount(disposable: number, amountCents: number): number {
  if (disposable <= 0) return 0
  return Math.round((amountCents * 10_000) / disposable)
}

function uniqueTiers(tiers: SavingTier[]): SavingTier[] {
  const seen = new Set<number>()
  const out: SavingTier[] = []
  for (const tier of tiers) {
    if (tier.amountCents <= 0 || seen.has(tier.amountCents)) continue
    seen.add(tier.amountCents)
    out.push(tier)
  }
  return out
}

function clampBps(bps: number): number {
  return Math.min(MAX_BPS, Math.max(MIN_BPS, bps))
}

export function recommendTiers(disposable: number, state: SavingState): SavingTier[] {
  if (disposable <= 0) return []

  if (state.checkins === 0) {
    return uniqueTiers(
      COLD_BPS.map((bps, i) => ({
        mode: (['t10', 't15', 't20'] as const)[i],
        bps,
        amountCents: amountFromBps(disposable, bps),
      })),
    )
  }

  const cap = Math.max(0, disposable - Math.round(state.spendEmaCents * SPEND_BUFFER))
  const modes: SavingTierMode[] = ['warm1', 'warm2', 'warm3']
  const tiers = WARM_FRACTIONS.map((frac, i) => {
    const rawBps = disposable > 0 ? Math.round((cap * frac * 10_000) / disposable) : 0
    const bps = clampBps(rawBps)
    return {
      mode: modes[i],
      bps,
      amountCents: amountFromBps(disposable, bps),
    }
  })
  return uniqueTiers(tiers)
}

export function tierAmount(disposable: number, mode: SavingTierMode, state: SavingState, customCents?: number): number {
  if (mode === 'custom') return Math.max(0, customCents ?? 0)
  const tiers = recommendTiers(disposable, state)
  const hit = tiers.find((t) => t.mode === mode)
  return hit?.amountCents ?? 0
}

export type ApplyCheckinInput = {
  state: SavingState
  disposableCents: number
  savingCents: number
  leftoverCents: number
  periodStartIso: string
  periodEndIso: string
  checkinIso: string
}

export type ApplyCheckinResult = {
  state: SavingState
  skipped: boolean
}

export function applyCheckin(input: ApplyCheckinInput): ApplyCheckinResult {
  const { disposableCents, savingCents, leftoverCents, periodStartIso, periodEndIso, checkinIso } = input
  const spendBudget = disposableCents - savingCents
  if (spendBudget <= 0) {
    return { state: input.state, skipped: true }
  }

  const totalDays = Math.max(1, diffDaysIso(periodStartIso, periodEndIso) + 1)
  const elapsed = Math.min(totalDays, Math.max(1, diffDaysIso(periodStartIso, checkinIso) + 1))

  const spentSoFar = Math.max(0, spendBudget - leftoverCents)
  let projected = Math.round((spentSoFar * totalDays) / elapsed)
  projected = Math.min(projected, spendBudget * EXTRAPOLATE_CAP)

  const prev = input.state
  const spendEmaCents =
    prev.checkins === 0
      ? projected
      : Math.round(EMA_NEW_WEIGHT * projected + (1 - EMA_NEW_WEIGHT) * prev.spendEmaCents)

  return {
    skipped: false,
    state: {
      spendEmaCents,
      checkins: prev.checkins + 1,
    },
  }
}

const CHECKIN_LEAD_DAYS: Record<PaySchedule['payCycle'], number> = {
  weekly: 3,
  fortnightly: 7,
}

export type CheckinWindow = {
  upcomingPayday: string
  periodStart: string
  periodEnd: string
  leadDays: number
  due: boolean
}

export function checkinWindow(schedule: PaySchedule, todayIso: string, hasCheckinForPayday: boolean): CheckinWindow {
  const bounds = periodFor(schedule, todayIso)
  const upcomingPayday = bounds.paymentDate
  const lead = CHECKIN_LEAD_DAYS[schedule.payCycle]
  const openFrom = addDaysIso(upcomingPayday, -lead)
  const due = !hasCheckinForPayday && todayIso >= openFrom && todayIso <= upcomingPayday

  return {
    upcomingPayday,
    periodStart: bounds.startDate,
    periodEnd: bounds.endDate,
    leadDays: lead,
    due,
  }
}

export function nextPaydayAfter(schedule: PaySchedule, paydayIso: string): string {
  const span = schedule.payCycle === 'weekly' ? 7 : 14
  const nextStart = addDaysIso(periodFor(schedule, paydayIso).startDate, span)
  return periodFor(schedule, nextStart).paymentDate
}

export { paydaysBetween, periodFor }