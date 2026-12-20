import { describe, expect, it } from 'vitest'
import {
  amountFromBps,
  applyCheckin,
  bpsFromAmount,
  disposableCents,
  recommendTiers,
  type SavingState,
} from './saving'

const cold: SavingState = { checkins: 0, spendEmaCents: 0 }

describe('disposableCents', () => {
  it('never goes negative', () => {
    expect(disposableCents(500_00, 600_00)).toBe(0)
    expect(disposableCents(1000_00, 400_00)).toBe(600_00)
  })
})

describe('recommendTiers cold start', () => {
  it('offers 10, 15, 20 percent', () => {
    const tiers = recommendTiers(1000_00, cold)
    expect(tiers.map((t) => t.amountCents)).toEqual([100_00, 150_00, 200_00])
  })
})

describe('recommendTiers warm', () => {
  it('raises caps when spend EMA is low', () => {
    const state: SavingState = { checkins: 2, spendEmaCents: 100_00 }
    const tiers = recommendTiers(1000_00, state)
    expect(tiers.length).toBeGreaterThan(0)
    const top = tiers[tiers.length - 1]
    expect(top.amountCents).toBeGreaterThan(150_00)
  })

  it('lowers caps when spend EMA is high', () => {
    const lowSpend: SavingState = { checkins: 2, spendEmaCents: 80_00 }
    const highSpend: SavingState = { checkins: 2, spendEmaCents: 600_00 }
    const lowTop = recommendTiers(1000_00, lowSpend).at(-1)!.amountCents
    const highTop = recommendTiers(1000_00, highSpend).at(-1)!.amountCents
    expect(highTop).toBeLessThan(lowTop)
  })
})

describe('custom bps', () => {
  it('round-trips amount and bps', () => {
    const d = 800_00
    const amount = 120_00
    expect(amountFromBps(d, bpsFromAmount(d, amount))).toBe(120_00)
  })
})

describe('applyCheckin', () => {
  const base = {
    disposableCents: 1000_00,
    savingCents: 150_00,
    periodStartIso: '2026-12-01',
    periodEndIso: '2026-12-14',
    checkinIso: '2026-12-08',
    state: cold,
  }

  it('skips when nothing left to spend', () => {
    const r = applyCheckin({ ...base, savingCents: 1000_00, leftoverCents: 0 })
    expect(r.skipped).toBe(true)
  })

  it('sets EMA from first check-in', () => {
    const r = applyCheckin({ ...base, leftoverCents: 400_00 })
    expect(r.skipped).toBe(false)
    expect(r.state.checkins).toBe(1)
    expect(r.state.spendEmaCents).toBeGreaterThan(0)
  })

  it('handles negative leftover as overspend', () => {
    const r = applyCheckin({ ...base, leftoverCents: -50_00 })
    expect(r.state.spendEmaCents).toBeGreaterThan(applyCheckin({ ...base, leftoverCents: 200_00 }).state.spendEmaCents)
  })
})