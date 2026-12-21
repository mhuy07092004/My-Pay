import { Router, type Request } from 'express'
import { z } from 'zod'
import type { Db } from '../deps'
import { AppError, check } from '../errors'
import { jobFromRow, rateFromRow, rateToColumns } from '../mappers'

const cents = z.number().int().min(0).max(1_000_000)

const AWARD_CODES = ['MA000003', 'MA000009', 'MA000119'] as const

const bandInput = z.object({
  id: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  startMinute: z.number().int().min(0).max(1440),
  endMinute: z.number().int().min(0).max(1440),
  rateCents: cents,
})

export const rateInput = z.object({
  weekday: cents,
  night1: cents,
  night2: cents,
  saturday: cents,
  sunday: cents,
  publicHoliday: cents,
  otFirst2: cents,
  otAfter2: cents,
  otSunday: cents,
  otPublicHoliday: cents,
  baseCents: cents.optional(),
  bands: z.array(bandInput).max(20).optional(),
})

const jobInput = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(['preset', 'custom']),
  award: z.enum(AWARD_CODES).default('MA000003'),
  status: z.string().max(20).default(''),
  level: z.string().max(5).default(''),
  age: z.string().max(5).default(''),
  overtimeEnabled: z.boolean(),
  claimsTaxFreeThreshold: z.boolean().optional(),
  payCycle: z.enum(['weekly', 'fortnightly']),
  scheduleStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  payDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rate: rateInput,
})

const idParam = z.string().uuid()

function jobColumns(body: z.infer<typeof jobInput>) {
  return {
    name: body.name,
    kind: body.kind,
    award: body.award,
    status: body.status,
    level: body.level,
    age: body.age,
    overtime_enabled: body.overtimeEnabled,
    base_cents: body.rate.baseCents ?? body.rate.weekday,
    rate_bands: body.rate.bands ?? [],
    ...rateToColumns(body.rate),
  }
}

async function setSchedule(
  db: Db,
  jobId: string,
  body: { payCycle: 'weekly' | 'fortnightly'; scheduleStart: string; payDate: string },
) {
  const { error } = await db.rpc('set_job_schedule', {
    p_job_id: jobId,
    p_cycle: body.payCycle,
    p_start: body.scheduleStart,
    p_pay_date: body.payDate,
  })
  if (error) check({ data: null, error })
}

async function setClaim(db: Db, jobId: string, claim: boolean) {
  const { error } = await db.rpc('set_tax_free_threshold', { p_job_id: jobId, p_claim: claim })
  if (error) check({ data: null, error })
}

async function setPrimary(db: Db, jobId: string) {
  const { error } = await db.rpc('set_primary_job', { p_job_id: jobId })
  if (error) check({ data: null, error })
}

async function ensurePrimaryJob(db: Db, userId: string) {
  const rows =
    check(
      await db
        .from('jobs')
        .select('id,is_primary,archived_at,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ) ?? []
  const active = rows.filter((j) => j.archived_at == null)
  if (active.length === 0) return
  if (active.some((j) => j.is_primary)) return
  await setPrimary(db, active[0].id as string)
}

/** Call after removing or archiving a job that was primary. */
async function reassignPrimary(db: Db, userId: string, excludeJobId: string) {
  const rows =
    check(
      await db
        .from('jobs')
        .select('id,archived_at,created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: true }),
    ) ?? []
  const next = rows.find((j) => j.archived_at == null && j.id !== excludeJobId)
  if (next) await setPrimary(db, next.id as string)
}

async function getJob(db: Db, id: string) {
  const row = check(await db.from('jobs').select('*').eq('id', id).maybeSingle())
  if (!row) throw new AppError(404, 'not_found')
  return jobFromRow(row)
}

export function jobsRouter(): Router {
  const router = Router()

  router.get('/jobs', async (req: Request, res) => {
    const includeArchived = req.query.archived === '1'
    let query = req.db!.from('jobs').select('*').order('created_at')
    if (!includeArchived) query = query.is('archived_at', null)
    const rows = check(await query) ?? []
    res.json({ jobs: rows.map(jobFromRow) })
  })

  router.post('/jobs', async (req, res) => {
    const body = jobInput.parse(req.body)
    const row = check(
      await req.db!
        .from('jobs')
        .insert({
          user_id: req.user!.id,
          ...jobColumns(body),
          pay_cycle: body.payCycle,
          schedule_start: body.scheduleStart,
          schedule_pay_date: body.payDate,
        })
        .select('*')
        .single(),
    )
    if (body.claimsTaxFreeThreshold) await setClaim(req.db!, row.id, true)
    await setSchedule(req.db!, row.id, body)
    await ensurePrimaryJob(req.db!, req.user!.id)
    res.status(201).json({ job: await getJob(req.db!, row.id) })
  })

  router.patch('/jobs/:id', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const body = jobInput.parse(req.body)
    const current = await getJob(req.db!, id)
    check(await req.db!.from('jobs').update(jobColumns(body)).eq('id', id).select('id').single())
    if (body.claimsTaxFreeThreshold !== undefined) await setClaim(req.db!, id, body.claimsTaxFreeThreshold)
    // set_job_schedule rebuilds every period of the job under new ids.
    if (
      current.payCycle !== body.payCycle ||
      current.scheduleStart !== body.scheduleStart ||
      current.payDate !== body.payDate
    ) {
      await setSchedule(req.db!, id, body)
    }
    res.json({ job: await getJob(req.db!, id) })
  })

  router.post('/jobs/:id/claim-tax-free-threshold', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const { claim } = z.object({ claim: z.boolean().default(true) }).parse(req.body ?? {})
    await setClaim(req.db!, id, claim)
    res.json({ job: await getJob(req.db!, id) })
  })

  router.put('/jobs/:id/primary', async (req, res) => {
    const id = idParam.parse(req.params.id)
    await setPrimary(req.db!, id)
    res.json({ job: await getJob(req.db!, id) })
  })

  /** Hard-delete a job that has no shifts. Otherwise hide it and drop its claim. */
  router.delete('/jobs/:id', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const db = req.db!
    const job = check(await db.from('jobs').select('id,is_primary').eq('id', id).maybeSingle())
    if (!job) throw new AppError(404, 'not_found')
    const used = check(await db.from('shifts').select('id').eq('job_id', id).limit(1)) ?? []
    const userId = req.user!.id
    const wasPrimary = Boolean(job.is_primary)
    if (used.length > 0) {
      check(
        await db
          .from('jobs')
          .update({
            archived_at: new Date().toISOString(),
            claims_tax_free_threshold: false,
            is_primary: false,
          })
          .eq('id', id)
          .select('id')
          .single(),
      )
      if (wasPrimary) await reassignPrimary(db, userId, id)
    } else {
      check(await db.from('jobs').delete().eq('id', id).select('id').single())
      if (wasPrimary) await reassignPrimary(db, userId, id)
    }
    res.status(204).end()
  })

  /** Preset rates from the award table, for the rate form. */
  router.get('/award-rates', async (req, res) => {
    const q = z
      .object({
        award: z.enum(AWARD_CODES).default('MA000003'),
        status: z.enum(['fullTime', 'partTime', 'casual']),
        level: z.coerce.number().int().min(0).max(6),
        age: z.coerce.number().int().min(10).max(120),
      })
      .parse(req.query)
    // Fast Food keeps its original level range (1-3).
    if (q.award === 'MA000003' && (q.level < 1 || q.level > 3)) throw new AppError(400, 'invalid')
    const age = Math.min(Math.max(q.age, 15), 21)
    const today = new Date().toISOString().slice(0, 10)
    const rows = check(
      await req.db!
        .from('award_rates')
        .select('*')
        .eq('award', q.award)
        .eq('status', q.status)
        .eq('level', q.level)
        .eq('age', age)
        .order('effective_from', { ascending: false }),
    )
    if (!rows || rows.length === 0) throw new AppError(404, 'not_found')
    // Latest set already in effect; before any set is effective, the earliest one.
    const chosen = rows.find((r) => r.effective_from <= today) ?? rows[rows.length - 1]
    res.json({ rate: rateFromRow({ ...chosen, overtime_enabled: true }) })
  })

  return router
}
