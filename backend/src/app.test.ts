import request from 'supertest'
import { beforeEach, describe, expect, it } from 'vitest'
import { createApp } from './app'
import type { AppDeps, Db } from './deps'
import { clearRulesCache } from './services/periods'

type Row = Record<string, unknown>
type Rows = Record<string, Row[]>

/** In-memory Supabase queries with equality filters and persisted inserts/updates. */
function fakeDb(
  tables: Rows,
  inserted: Array<{ table: string; row: unknown }> = [],
  rpcs: Array<{ fn: string; args: unknown }> = [],
): Db {
  const from = (table: string) => {
    let update: Row | undefined
    const filters: [string, unknown][] = []
    const chain: Record<string, unknown> = {}
    const done = (one: boolean) => {
      const rows = (tables[table] ?? []).filter((row) => filters.every(([key, value]) => row[key] === value))
      if (update) for (const row of rows) Object.assign(row, update)
      return Promise.resolve({ data: one ? (rows[0] ?? null) : rows, error: null })
    }
    for (const m of ['select', 'in', 'is', 'order', 'gt', 'lte', 'range', 'limit', 'delete', 'upsert']) {
      chain[m] = () => chain
    }
    chain.eq = (key: string, value: unknown) => {
      filters.push([key, value])
      return chain
    }
    chain.update = (patch: Row) => {
      update = patch
      return chain
    }
    chain.insert = (row: Row) => {
      inserted.push({ table, row })
      const full = { id: row.id ?? '11111111-1111-4111-8111-111111111111', ...row }
      tables[table] = [...(tables[table] ?? []), full]
      return chain
    }
    chain.single = () => done(true)
    chain.maybeSingle = () => done(true)
    chain.then = (resolve: (v: unknown) => unknown) => done(false).then(resolve)
    return chain
  }
  return {
    from,
    rpc: async (fn: string, args: unknown) => {
      rpcs.push({ fn, args })
      if (fn === 'save_day') {
        return { data: { affected: ['11111111-1111-4111-8111-111111111111'], deleted: [] }, error: null }
      }
      return { data: null, error: null }
    },
  } as unknown as Db
}

function makeApp(tables: Rows = {}) {
  const inserted: Array<{ table: string; row: unknown }> = []
  const rpcs: Array<{ fn: string; args: unknown }> = []
  const deps: AppDeps = {
    corsOrigin: '*',
    verifyToken: async (token) => (token === 'good' ? { id: 'user-1', email: 'a@b.com' } : null),
    createDb: () => fakeDb(tables, inserted, rpcs),
  }
  return { app: createApp(deps), inserted, rpcs }
}

const auth = { Authorization: 'Bearer good' }

beforeEach(() => {
  clearRulesCache()
})

describe('auth', () => {
  it('rejects requests without a token', async () => {
    const { app } = makeApp()
    const res = await request(app).get('/api/jobs')
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'unauthorized' })
  })

  it('rejects an invalid token', async () => {
    const { app } = makeApp()
    const res = await request(app).get('/api/jobs').set('Authorization', 'Bearer nope')
    expect(res.status).toBe(401)
  })

  it('exposes /api/health without auth', async () => {
    const { app } = makeApp()
    expect((await request(app).get('/api/health')).status).toBe(200)
  })
})

describe('validation', () => {
  it('400 on a malformed period body', async () => {
    const { app } = makeApp()
    const res = await request(app).put('/api/days/not-a-date').set(auth).send({ shifts: [] })
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('invalid_request')
  })

  it('saves the earlier shift as part 1 whatever the input order', async () => {
    const { app, rpcs } = makeApp()
    const shift = (checkIn: string, checkOut: string) => ({
      jobId: '11111111-1111-4111-8111-111111111111',
      checkIn,
      checkOut,
      breakMinutes: 0,
      publicHoliday: false,
      overtimeMinutes: 0,
    })
    const res = await request(app)
      .put('/api/days/2026-11-07')
      .set(auth)
      .send({ shifts: [shift('14:00', '22:00'), shift('06:00', '10:00')] })
    expect(res.status).toBe(200)
    const args = rpcs[0].args as { p_shifts: Array<{ checkIn: string }> }
    expect(args.p_shifts.map((s) => s.checkIn)).toEqual(['06:00', '14:00'])
  })

  it('400 on a bad shift body', async () => {
    const { app } = makeApp()
    const res = await request(app)
      .put('/api/days/2026-11-07')
      .set(auth)
      .send({ shifts: [{ jobId: 'not-a-uuid' }] })
    expect(res.status).toBe(400)
  })
})

describe('job update', () => {
  const jobId = '22222222-2222-4222-8222-222222222222'
  const row = {
    id: jobId,
    name: 'Logistics',
    kind: 'custom',
    status: '',
    level: '',
    age: '',
    overtime_enabled: false,
    claims_tax_free_threshold: false,
    pay_cycle: 'fortnightly',
    schedule_start: '2026-11-16',
    schedule_pay_date: '2026-12-04',
  }
  const zero = {
    weekday: 0, night1: 0, night2: 0, saturday: 0, sunday: 0, publicHoliday: 0,
    otFirst2: 0, otAfter2: 0, otSunday: 0, otPublicHoliday: 0,
  }
  const body = (payDate: string) => ({
    name: 'Logistics',
    kind: 'custom',
    overtimeEnabled: false,
    claimsTaxFreeThreshold: true,
    payCycle: 'fortnightly',
    scheduleStart: '2026-11-16',
    payDate,
    rate: zero,
  })

  it('keeps periods when the schedule is unchanged', async () => {
    const { app, rpcs } = makeApp({ jobs: [row] })
    const res = await request(app).patch(`/api/jobs/${jobId}`).set(auth).send(body('2026-12-04'))
    expect(res.status).toBe(200)
    expect(rpcs.map((r) => r.fn)).toEqual(['set_tax_free_threshold'])
  })

  it('rebuilds periods when the schedule changes', async () => {
    const { app, rpcs } = makeApp({ jobs: [row] })
    const res = await request(app).patch(`/api/jobs/${jobId}`).set(auth).send(body('2026-12-02'))
    expect(res.status).toBe(200)
    expect(rpcs.map((r) => r.fn)).toContain('set_job_schedule')
  })
})

describe('bootstrap', () => {
  it('rejects a request without a token', async () => {
    const { app } = makeApp()
    const res = await request(app).get('/api/bootstrap')
    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'unauthorized' })
  })

  it('returns one payload and refuses caches', async () => {
    const { app } = makeApp({
      profiles: [{ id: 'user-1', first_name: 'Ada', last_name: 'Lovelace', state: 'VIC' }],
      tax_profiles: [{ user_id: 'user-1', residency: 'resident' }],
      jobs: [
        {
          id: 'j1',
          name: 'Cafe',
          kind: 'custom',
          status: '',
          level: '',
          age: '',
          overtime_enabled: false,
          claims_tax_free_threshold: false,
        },
      ],
      pay_periods: [
        {
          id: 'p1',
          job_id: 'j1',
          start_date: '2026-11-02',
          end_date: '2026-11-08',
          payment_date: '2026-11-11',
          pay_cycle: 'weekly',
          actual_net_cents: null,
        },
      ],
      shifts: [],
      public_holidays: [{ state: 'VIC', holiday_date: '2026-11-03', name: 'Cup Day', starts_at: null }],
    })
    const res = await request(app).get('/api/bootstrap').set(auth)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('private, no-store')
    expect(res.body.profile).toEqual({
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'a@b.com',
      state: 'VIC',
      yearStart: 'financial',
    })
    expect(res.body.taxProfile.residency).toBe('resident')
    expect(res.body.taxProfile.payCycle).toBeUndefined()
    expect(res.body.jobs[0]).toMatchObject({ id: 'j1', name: 'Cafe' })
    expect(res.body.holidays).toEqual([{ date: '2026-11-03', name: 'Cup Day', fromMinute: null }])
    expect(res.body.periods).toEqual([
      {
        id: 'p1',
        jobId: 'j1',
        startDate: '2026-11-02',
        endDate: '2026-11-08',
        paymentDate: '2026-11-11',
        payCycle: 'weekly',
        actualCents: null,
        actualGrossCents: null,
        actualPaygCents: null,
        actualMinutes: null,
        shifts: [],
      },
    ])
    expect(res.body.periods[0].totals).toBeUndefined()
    expect(Array.isArray(res.body.coeffSets)).toBe(true)
  })
})

describe('period payslip actuals', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const path = `/api/periods/${id}`
  function fixture() {
    const row: Row = {
      id, job_id: 'j1', start_date: '2026-11-02', end_date: '2026-11-15',
      pay_cycle: 'fortnightly', actual_net_cents: 48001,
    }
    const { app } = makeApp({
      pay_periods: [row],
      tax_withholding_coefficients: [
        { effective_from: '2026-07-01', scale: 2, seq: 1, lt: null, a: '0', b: '0' },
      ],
    })
    return { app, row }
  }

  it('roundtrips partial edits, zero, replacement maps and clears through GET and bootstrap', async () => {
    const { app, row } = fixture()
    const patch = (body: Row) => request(app).patch(path).set(auth).send(body).expect(200)
    const checkReads = async (expected: Row) => {
      expect(row).toMatchObject({
        actual_net_cents: expected.actualCents,
        actual_gross_cents: expected.actualGrossCents,
        actual_payg_cents: expected.actualPaygCents,
      })
      expect(row.actual_minutes).toEqual(expected.actualMinutes)
      const get = await request(app).get(path).set(auth).expect(200)
      const list = await request(app).get('/api/periods').set(auth).expect(200)
      const bootstrap = await request(app).get('/api/bootstrap').set(auth).expect(200)
      for (const period of [get.body.period, list.body.periods[0], bootstrap.body.periods[0]]) {
        expect(period).toMatchObject(expected)
        expect(period.actualMinutes).toEqual(expected.actualMinutes)
      }
    }

    await patch({ actualGrossCents: 1_000_000_000, actualMinutes: { weekday: 14 * 24 * 60, night1: 0 } })
    const updated = await patch({ actualPaygCents: 0 })
    const first = {
      actualCents: 48001, actualGrossCents: 1_000_000_000, actualPaygCents: 0,
      actualMinutes: { weekday: 14 * 24 * 60, night1: 0 },
    }
    expect(updated.body.period).toMatchObject(first)
    await checkReads(first)
    await patch({ actualCents: 0, actualGrossCents: null, actualMinutes: { sunday: 0 } })
    const second = { actualCents: 0, actualGrossCents: null, actualPaygCents: 0, actualMinutes: { sunday: 0 } }
    await checkReads(second)
    await patch({ actualMinutes: {} })
    await checkReads({ ...second, actualMinutes: null })
    await patch({ actualMinutes: { otFirst2: 15 } })
    const cleared = { actualCents: null, actualGrossCents: null, actualPaygCents: null, actualMinutes: null }
    await patch(cleared)
    await checkReads(cleared)
  })

  it.each([
    { actualCents: -1 }, { actualGrossCents: 10.1 }, { actualPaygCents: 1_000_000_001 },
    { actualGrossCents: '0' }, { actualMinutes: { weekday: 0.1 } },
    { actualMinutes: { night2: -1 } }, { actualMinutes: { sunday: Number.MAX_SAFE_INTEGER + 1 } },
    { actualMinutes: { '': 0 } }, { actualMinutes: [] },
  ])('rejects invalid values atomically: %j', async (invalid) => {
    const { app } = fixture()
    await request(app).patch(path).set(auth).send({ actualCents: 123, ...invalid }).expect(400)
    const get = await request(app).get(path).set(auth).expect(200)
    expect(get.body.period).toMatchObject({
      actualCents: 48001, actualGrossCents: null, actualPaygCents: null, actualMinutes: null,
    })
  })
})

describe('main flow', () => {
  it('lists jobs mapped from rows', async () => {
    const { app } = makeApp({
      jobs: [
        {
          id: 'j1',
          name: 'Cafe',
          kind: 'custom',
          status: '',
          level: '',
          age: '',
          overtime_enabled: true,
          claims_tax_free_threshold: true,
          saturday_cents: 3000,
        },
      ],
    })
    const res = await request(app).get('/api/jobs').set(auth)
    expect(res.status).toBe(200)
    expect(res.body.jobs[0]).toMatchObject({
      id: 'j1',
      name: 'Cafe',
      claimsTaxFreeThreshold: true,
      rate: { saturday: 3000, overtimeEnabled: true },
    })
  })

  it('lists savings mapped from rows', async () => {
    const { app } = makeApp({
      savings: [
        {
          id: 's1',
          name: 'Laptop',
          price_cents: 200_000,
          note: 'upgrade',
          created_at: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    const res = await request(app).get('/api/savings').set(auth)
    expect(res.status).toBe(200)
    expect(res.body.savings[0]).toMatchObject({
      id: 's1',
      name: 'Laptop',
      priceCents: 200_000,
      note: 'upgrade',
    })
  })

  it('saves a day and returns the periods that hold those shifts', async () => {
    const created = {
      id: '11111111-1111-4111-8111-111111111111',
      job_id: 'j1',
      start_date: '2026-11-02',
      end_date: '2026-11-15',
      payment_date: '2026-11-18',
      pay_cycle: 'fortnightly',
      actual_net_cents: null,
    }
    const { app, rpcs } = makeApp({
      pay_periods: [created],
      tax_withholding_coefficients: [
        { effective_from: '2026-07-01', scale: 2, seq: 1, lt: null, a: '0', b: '0' },
      ],
    })
    const res = await request(app)
      .put('/api/days/2026-11-07')
      .set(auth)
      .send({
        shifts: [
          {
            jobId: '11111111-1111-4111-8111-111111111111',
            checkIn: '09:00',
            checkOut: '17:00',
            breakMinutes: 0,
            publicHoliday: false,
            overtimeMinutes: 0,
          },
        ],
      })
    expect(res.status).toBe(200)
    expect(rpcs[0].fn).toBe('save_day')
    expect(res.body.deleted).toEqual([])
    expect(res.body.periods[0]).toMatchObject({
      startDate: '2026-11-02',
      endDate: '2026-11-15',
      paymentDate: '2026-11-18',
      payCycle: 'fortnightly',
      totals: { grossCents: 0, taxCents: 0 },
    })
  })
})

describe('savings validation', () => {
  it('400 on a malformed saving body', async () => {
    const { app } = makeApp({ savings: [] })
    const res = await request(app).post('/api/savings').set(auth).send({ name: '', priceCents: -1 })
    expect(res.status).toBe(400)
  })
})

describe('debts', () => {
  it('lists debts mapped from rows', async () => {
    const { app } = makeApp({
      debts: [
        {
          id: 'rent1',
          name: 'Rent',
          kind: 'rent',
          total_cents: null,
          installments: null,
          remaining: null,
          amount_cents: 0,
          every: 1,
          unit: 'week',
          due_interval: 'weekly',
          next_due_date: '2026-12-20',
          section_name: null,
          section_color: null,
          paid_installments: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
        {
          id: 'd1',
          name: 'Laptop',
          kind: 'installment',
          total_cents: 200_000,
          installments: 4,
          remaining: 2,
          amount_cents: null,
          every: 2,
          unit: 'week',
          due_interval: 'fortnightly',
          next_due_date: '2026-12-20',
          section_name: 'AfterPay',
          section_color: '#B2FCE4',
          paid_installments: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    const res = await request(app).get('/api/debts').set(auth)
    expect(res.status).toBe(200)
    const laptop = res.body.debts.find((d: { id: string }) => d.id === 'd1')
    expect(laptop).toMatchObject({
      id: 'd1',
      name: 'Laptop',
      kind: 'installment',
      totalCents: 200_000,
      installments: 4,
      remaining: 2,
      every: 2,
      unit: 'week',
      interval: 'fortnightly',
      nextDueDate: '2026-12-20',
      sectionName: 'AfterPay',
      sectionColor: '#B2FCE4',
    })
  })
})

describe('primary job', () => {
  const jobId = '11111111-1111-4111-8111-111111111111'

  it('sets primary via rpc', async () => {
    const { app, rpcs } = makeApp({
      jobs: [
        {
          id: jobId,
          name: 'Cafe',
          kind: 'custom',
          status: '',
          level: '',
          age: '',
          claims_tax_free_threshold: false,
          is_primary: false,
          archived_at: null,
          pay_cycle: 'fortnightly',
          schedule_start: '2026-01-01',
          schedule_pay_date: '2026-01-15',
          weekday_cents: 2500,
          created_at: '2026-01-01',
        },
      ],
    })
    const res = await request(app).put(`/api/jobs/${jobId}/primary`).set(auth)
    expect(res.status).toBe(200)
    expect(rpcs).toContainEqual({ fn: 'set_primary_job', args: { p_job_id: jobId } })
    expect(res.body.job).toMatchObject({ isPrimary: false })
  })
})

describe('debt paid instalments', () => {
  const debtId = '22222222-2222-4222-8222-222222222222'

  it('marks an instalment paid', async () => {
    const { app } = makeApp({
      debts: [
        {
          id: debtId,
          name: 'AfterPay',
          kind: 'installment',
          total_cents: 100_00,
          installments: 4,
          remaining: 4,
          amount_cents: null,
          every: 2,
          unit: 'week',
          due_interval: 'fortnightly',
          next_due_date: '2026-12-20',
          paid_installments: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    const res = await request(app)
      .put(`/api/debts/${debtId}/paid`)
      .set(auth)
      .send({ installment: 2, paid: true })
    expect(res.status).toBe(200)
    expect(res.body.debt.paidInstallments).toEqual([2])
  })
})

describe('debts validation', () => {
  it('creates default rent on list when missing', async () => {
    const { app, inserted } = makeApp({ debts: [] })
    const res = await request(app).get('/api/debts').set(auth)
    expect(res.status).toBe(200)
    expect(res.body.debts).toHaveLength(1)
    expect(res.body.debts[0]).toMatchObject({ kind: 'rent', name: 'Rent', amountCents: 0 })
    expect(inserted.some((row) => row.table === 'debts')).toBe(true)
  })

  it('rejects creating rent via POST', async () => {
    const { app } = makeApp({ debts: [] })
    const res = await request(app)
      .post('/api/debts')
      .set(auth)
      .send({
        kind: 'rent',
        amountCents: 0,
        nextDueDate: '2026-12-20',
        cadence: { every: 1, unit: 'week' },
      })
    expect(res.status).toBe(400)
  })

  const rentId = '33333333-3333-4333-8333-333333333333'

  it('patches rent without section fields', async () => {
    const { app } = makeApp({
      debts: [
        {
          id: rentId,
          name: 'Rent',
          kind: 'rent',
          total_cents: null,
          installments: null,
          remaining: null,
          amount_cents: 0,
          every: 1,
          unit: 'week',
          due_interval: 'weekly',
          next_due_date: '2026-12-20',
          section_name: null,
          section_color: null,
          paid_installments: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    const res = await request(app)
      .patch(`/api/debts/${rentId}`)
      .set(auth)
      .send({
        kind: 'rent',
        amountCents: 50_000,
        nextDueDate: '2026-12-27',
        cadence: { every: 2, unit: 'week' },
      })
    expect(res.status).toBe(200)
    expect(res.body.debt).toMatchObject({
      kind: 'rent',
      amountCents: 50_000,
      nextDueDate: '2026-12-27',
      every: 2,
      unit: 'week',
      interval: 'fortnightly',
    })
  })

  it('patches rent with null section fields', async () => {
    const { app } = makeApp({
      debts: [
        {
          id: rentId,
          name: 'Rent',
          kind: 'rent',
          total_cents: null,
          installments: null,
          remaining: null,
          amount_cents: 0,
          every: 1,
          unit: 'week',
          due_interval: 'weekly',
          next_due_date: '2026-12-20',
          section_name: null,
          section_color: null,
          paid_installments: [],
          created_at: '2026-11-01T00:00:00.000Z',
        },
      ],
    })
    const res = await request(app)
      .patch(`/api/debts/${rentId}`)
      .set(auth)
      .send({
        kind: 'rent',
        amountCents: 25_000,
        nextDueDate: '2026-12-20',
        cadence: { every: 1, unit: 'week' },
        sectionName: null,
        sectionColor: null,
      })
    expect(res.status).toBe(200)
    expect(res.body.debt).toMatchObject({
      kind: 'rent',
      amountCents: 25_000,
      sectionName: null,
      sectionColor: null,
    })
  })

  it('400 on a malformed debt body', async () => {
    const { app } = makeApp({ debts: [] })
    const res = await request(app)
      .post('/api/debts')
      .set(auth)
      .send({
        kind: 'installment',
        name: '',
        totalCents: 0,
        installments: 4,
        remaining: 5,
        interval: 'fortnightly',
        nextDueDate: 'bad',
      })
    expect(res.status).toBe(400)
  })
})
