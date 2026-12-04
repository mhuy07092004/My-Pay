import type { RawPeriodDto } from '@my-pay/engine'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { JobDto } from '../rates'
import { handleMock } from './mockApi'
import { readJson, removeKey, writeJson } from './storage'

vi.mock('../supabaseClient', () => ({ supabase: {} }))

const email = 'payslip@example.test'
const storeKey = `mypay-mock:store:${email}`
type Bootstrap = { jobs: JobDto[]; periods: RawPeriodDto[] }
const bootstrap = () => handleMock<Bootstrap>('/bootstrap')
const get = (id: string) => handleMock<{ period: RawPeriodDto }>(`/periods/${id}`)
const patch = (id: string, body: unknown) =>
  handleMock<{ period: RawPeriodDto }>(`/periods/${id}`, { method: 'PATCH', body })
const empty = { actualCents: null, actualGrossCents: null, actualPaygCents: null, actualMinutes: null }

beforeEach(() => {
  removeKey(storeKey)
  writeJson('mypay-mock:session', { user: { email } })
})

describe('mock payslip storage', () => {
  it('roundtrips separate edits, preserves zero and resets to null', async () => {
    const { periods: [seed] } = await bootstrap()
    const minutes = { weekday: 14 * 24 * 60, night1: 0 }
    await patch(seed.id, { actualGrossCents: 0, actualPaygCents: 1_000_000_000 })
    await patch(seed.id, { actualMinutes: minutes })
    const expected = { actualCents: seed.actualCents, actualGrossCents: 0, actualPaygCents: 1_000_000_000, actualMinutes: minutes }
    expect((await get(seed.id)).period).toMatchObject(expected)
    expect((await handleMock<Bootstrap>('/periods')).periods[0]).toMatchObject(expected)
    expect((await bootstrap()).periods[0]).toMatchObject(expected)
    await patch(seed.id, { actualCents: 0, actualMinutes: { sunday: 0 } })
    const replaced = (await get(seed.id)).period
    expect(replaced.actualMinutes).toEqual({ sunday: 0 })
    expect(replaced.actualCents).toBe(0)
    await patch(seed.id, { actualPaygCents: null, actualMinutes: {} })
    expect((await bootstrap()).periods[0]).toMatchObject({ ...empty, actualCents: 0, actualGrossCents: 0 })
    await patch(seed.id, { actualMinutes: minutes })
    await patch(seed.id, empty)
    expect((await get(seed.id)).period).toMatchObject(empty)
    expect((await bootstrap()).periods[0]).toMatchObject(empty)
  })

  it('reads legacy data without inventing earnings, tax or missing hour categories', async () => {
    const { periods: [seed] } = await bootstrap()
    const store = readJson<{ periods: Record<string, unknown>[] }>(storeKey)!
    const legacy = store.periods[0]
    delete legacy.actualGrossCents
    delete legacy.actualPaygCents
    legacy.actualCents = 0
    legacy.actualMinutes = { saturday: 0, weekday: 25000 }
    writeJson(storeKey, store)
    const period = (await bootstrap()).periods[0]
    expect(period).toMatchObject({ ...empty, actualCents: 0, actualMinutes: legacy.actualMinutes })
    expect(period.actualMinutes).toEqual(legacy.actualMinutes)
    await patch(seed.id, { actualGrossCents: 12 })
    expect((await get(seed.id)).period.actualMinutes).toEqual(legacy.actualMinutes)
    delete legacy.actualCents
    delete legacy.actualMinutes
    writeJson(storeKey, store)
    expect((await get(seed.id)).period).toMatchObject(empty)
  })

  it.each([
    { actualCents: -1 }, { actualGrossCents: 10.1 }, { actualPaygCents: 1_000_000_001 },
    { actualGrossCents: '0' }, { actualMinutes: { weekday: 0.1 } },
    { actualMinutes: { night2: -1 } }, { actualMinutes: { sunday: Number.MAX_SAFE_INTEGER + 1 } },
    { actualMinutes: { invalid: 0 } }, { actualMinutes: [] },
  ])('rejects invalid values atomically: %j', async (invalid) => {
    const { periods: [seed] } = await bootstrap()
    await expect(patch(seed.id, { actualCents: 123, ...invalid })).rejects.toMatchObject({ status: 400 })
    expect((await get(seed.id)).period).toEqual(seed)
  })

  it.each(['actualGrossCents', 'actualPaygCents'] as const)(
    'retains a lone zero %s after last-shift deletion and only across matching schedule bounds',
    async (key) => {
      const { jobs: [job], periods: [seed] } = await bootstrap()
      const day = '/days/2026-11-10'
      const put = (shifts: unknown[]) =>
        handleMock<{ periods: RawPeriodDto[]; deleted: string[] }>(day, { method: 'PUT', body: { shifts } })
      const schedule = (changes: Partial<JobDto>) => handleMock(`/jobs/${job.id}`, {
        method: 'PATCH', body: { ...job, overtimeEnabled: job.rate.overtimeEnabled, ...changes },
      })
      const { periods: [period] } = await put([seed.shifts[0]])
      const actuals = { ...empty, [key]: 0 }
      await patch(period.id, { [key]: 0 })
      expect(await put([])).toMatchObject({ deleted: [], periods: [{ id: period.id, ...actuals, shifts: [] }] })
      await schedule({})
      expect((await get(period.id)).period).toMatchObject(actuals)
      await schedule({ payDate: '2026-11-10' })
      const after = await bootstrap()
      expect(after.periods).toHaveLength(2)
      expect(after.periods.find((p) => p.startDate === period.startDate)).toMatchObject({
        ...actuals, endDate: period.endDate, paymentDate: '2026-11-24', shifts: [],
      })
      expect(after.periods.find((p) => p.startDate === seed.startDate)).toMatchObject({
        actualCents: seed.actualCents, shifts: seed.shifts,
      })
      await schedule({ payCycle: 'weekly', payDate: '2026-11-02' })
      const rebuilt = (await bootstrap()).periods
      expect(rebuilt.length).toBeGreaterThan(0)
      for (const p of rebuilt) {
        expect(p).toMatchObject(empty)
        expect(p.shifts.length).toBeGreaterThan(0)
      }
    },
  )
})
