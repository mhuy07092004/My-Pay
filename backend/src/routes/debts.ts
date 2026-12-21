import { Router, type Request } from 'express'
import { z } from 'zod'
import { AppError, check } from '../errors'
import { cadenceToLegacyInterval, debtFromRow, type DebtDto } from '../mappers'

const idParam = z.string().uuid()

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/)

const cadenceSchema = z.object({
  every: z.number().int().min(1).max(365),
  unit: z.enum(['day', 'week', 'month', 'year']),
})

const legacyInterval = z.enum(['weekly', 'fortnightly', 'monthly'])

const sectionFields = {
  sectionName: z.string().trim().min(1).max(40).nullable().optional(),
  sectionColor: hexColor.nullable().optional(),
}

function sectionColumns(body: { sectionName?: string | null; sectionColor?: string | null }) {
  const name = body.sectionName ?? null
  const color = body.sectionColor ?? null
  return { section_name: name, section_color: color }
}

function sectionRefine() {
  return (body: { sectionName?: string | null; sectionColor?: string | null }) => {
    const name = body.sectionName ?? null
    const color = body.sectionColor ?? null
    return (name === null && color === null) || (name !== null && color !== null)
  }
}

function resolveCadence(body: {
  cadence?: z.infer<typeof cadenceSchema>
  interval?: z.infer<typeof legacyInterval>
}): z.infer<typeof cadenceSchema> {
  if (body.cadence) return body.cadence
  if (body.interval === 'weekly') return { every: 1, unit: 'week' }
  if (body.interval === 'fortnightly') return { every: 2, unit: 'week' }
  if (body.interval === 'monthly') return { every: 1, unit: 'month' }
  throw new Error('cadence_required')
}

const installmentInput = z
  .object({
    kind: z.literal('installment'),
    name: z.string().trim().min(1).max(80),
    totalCents: z.number().int().min(1).max(100_000_000),
    installments: z.number().int().min(1).max(240),
    remaining: z.number().int().min(1).max(240),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    cadence: cadenceSchema.optional(),
    interval: legacyInterval.optional(),
    ...sectionFields,
  })
  .refine((body) => body.remaining <= body.installments, {
    message: 'remaining_lte_installments',
    path: ['remaining'],
  })
  .refine(sectionRefine(), { message: 'section_pair', path: ['sectionName'] })
  .refine((body) => Boolean(body.cadence || body.interval), {
    message: 'cadence_required',
    path: ['cadence'],
  })

const ongoingInput = z
  .object({
    kind: z.literal('ongoing'),
    name: z.string().trim().min(1).max(80),
    amountCents: z.number().int().min(1).max(100_000_000),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    cadence: cadenceSchema,
    ...sectionFields,
  })
  .refine(sectionRefine(), { message: 'section_pair', path: ['sectionName'] })

const rentInput = z
  .object({
    kind: z.literal('rent'),
    amountCents: z.number().int().min(0).max(100_000_000),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    cadence: cadenceSchema,
    name: z.string().trim().optional(),
    ...sectionFields,
  })
  .refine(sectionRefine(), { message: 'section_pair', path: ['sectionName'] })

const debtInput = z.union([installmentInput, ongoingInput, rentInput])

const rentPatchInput = z
  .object({
    kind: z.literal('rent'),
    amountCents: z.number().int().min(0).max(100_000_000),
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    cadence: cadenceSchema,
    ...sectionFields,
  })
  .strict()
  .refine(sectionRefine(), { message: 'section_pair', path: ['sectionName'] })

const RESERVED_DEBT_NAME = 'rent'

function isReservedDebtName(name: string): boolean {
  return name.trim().toLowerCase() === RESERVED_DEBT_NAME
}

function defaultRentRow(userId: string, todayIso: string) {
  return {
    user_id: userId,
    kind: 'rent' as const,
    name: 'Rent',
    amount_cents: 0,
    every: 1,
    unit: 'week' as const,
    due_interval: 'weekly' as const,
    next_due_date: todayIso,
    paid_installments: [] as number[],
    total_cents: null,
    installments: null,
    remaining: null,
    section_name: null,
    section_color: null,
  }
}

async function ensureDefaultRent(req: Request, todayIso: string): Promise<void> {
  const existing = check(
    await req.db!.from('debts').select('id').eq('kind', 'rent').maybeSingle(),
  )
  if (existing) return
  check(
    await req
      .db!.from('debts')
      .insert(defaultRentRow(req.user!.id, todayIso))
      .select('id')
      .maybeSingle(),
  )
}

function rowFromBody(body: z.infer<typeof debtInput>) {
  const cadence =
    body.kind === 'installment'
      ? resolveCadence(body)
      : body.cadence
  const due_interval = cadenceToLegacyInterval(cadence)
  const base = {
    due_interval,
    every: cadence.every,
    unit: cadence.unit,
    next_due_date: body.nextDueDate,
    ...sectionColumns(body),
  }
  if (body.kind === 'installment') {
    return {
      kind: 'installment',
      name: body.name,
      total_cents: body.totalCents,
      installments: body.installments,
      remaining: body.remaining,
      amount_cents: null,
      ...base,
    }
  }
  if (body.kind === 'ongoing') {
    return {
      kind: 'ongoing',
      name: body.name,
      total_cents: null,
      installments: null,
      remaining: null,
      amount_cents: body.amountCents,
      ...base,
    }
  }
  return {
    kind: 'rent',
    name: 'Rent',
    total_cents: null,
    installments: null,
    remaining: null,
    amount_cents: body.amountCents,
    ...base,
  }
}

function cadenceChanged(before: DebtDto, body: z.infer<typeof debtInput>): boolean {
  const cadence =
    body.kind === 'installment' ? resolveCadence(body) : body.cadence
  return (
    before.nextDueDate !== body.nextDueDate ||
    before.every !== cadence.every ||
    before.unit !== cadence.unit
  )
}

export function debtsRouter(): Router {
  const router = Router()

  router.get('/debts', async (req, res) => {
    const todayIso = new Date().toISOString().slice(0, 10)
    await ensureDefaultRent(req, todayIso)
    const rows =
      check(
        await req
          .db!.from('debts')
          .select('*')
          .order('created_at', { ascending: false }),
      ) ?? []
    res.json({ debts: rows.map(debtFromRow) })
  })

  router.post('/debts', async (req, res) => {
    const body = debtInput.parse(req.body)
    if (body.kind === 'rent') throw new AppError(400, 'invalid_request')
    if ('name' in body && isReservedDebtName(body.name)) throw new AppError(400, 'invalid_request')
    const row = check(
      await req
        .db!.from('debts')
        .insert({
          user_id: req.user!.id,
          paid_installments: [],
          ...rowFromBody(body),
        })
        .select('*')
        .single(),
    )
    res.status(201).json({ debt: debtFromRow(row) })
  })

  router.patch('/debts/:id', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const existingRow = check(
      await req.db!.from('debts').select('*').eq('id', id).maybeSingle(),
    )
    if (!existingRow) throw new AppError(404, 'not_found')
    const existing = debtFromRow(existingRow)

    if (existing.kind === 'rent') {
      const body = rentPatchInput.parse(req.body)
      const cadence = body.cadence
      const paid = cadenceChanged(existing, body) ? [] : existing.paidInstallments
      const updated = check(
        await req
          .db!.from('debts')
          .update({
            paid_installments: paid,
            kind: 'rent',
            name: 'Rent',
            amount_cents: body.amountCents,
            every: cadence.every,
            unit: cadence.unit,
            due_interval: cadenceToLegacyInterval(cadence),
            next_due_date: body.nextDueDate,
            total_cents: null,
            installments: null,
            remaining: null,
            section_name: null,
            section_color: null,
          })
          .eq('id', id)
          .select('*')
          .single(),
      )
      if (!updated) throw new AppError(404, 'not_found')
      res.json({ debt: debtFromRow(updated) })
      return
    }

    const body = debtInput.parse(req.body)
    if (body.kind === 'rent') throw new AppError(400, 'invalid_request')
    if ('name' in body && isReservedDebtName(body.name)) throw new AppError(400, 'invalid_request')

    let paid = existing.paidInstallments
    if (existing.kind === 'installment' && body.kind === 'installment') {
      paid = paid.filter((n) => n <= body.installments)
    } else if (body.kind !== 'installment' && cadenceChanged(existing, body)) {
      paid = []
    }

    const updated = check(
      await req
        .db!.from('debts')
        .update({
          paid_installments: paid,
          ...rowFromBody(body),
        })
        .eq('id', id)
        .select('*')
        .single(),
    )
    if (!updated) throw new AppError(404, 'not_found')
    res.json({ debt: debtFromRow(updated) })
  })

  router.put('/debts/:id/paid', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const { installment, paid } = z
      .object({
        installment: z.number().int().min(1).max(50_000),
        paid: z.boolean(),
      })
      .parse(req.body)
    const row = check(await req.db!.from('debts').select('*').eq('id', id).maybeSingle())
    if (!row) throw new AppError(404, 'not_found')
    const debt = debtFromRow(row)
    if (debt.kind === 'installment' && debt.installments !== null && installment > debt.installments) {
      throw new AppError(400, 'invalid_request')
    }
    const set = new Set(debt.paidInstallments)
    if (paid) set.add(installment)
    else set.delete(installment)
    const next = [...set].sort((a, b) => a - b)
    const updated = check(
      await req
        .db!.from('debts')
        .update({ paid_installments: next })
        .eq('id', id)
        .select('*')
        .single(),
    )
    res.json({ debt: debtFromRow(updated) })
  })

  router.delete('/debts/:id', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const row = check(await req.db!.from('debts').select('kind').eq('id', id).maybeSingle())
    if (!row) throw new AppError(404, 'not_found')
    if (row.kind === 'rent') throw new AppError(400, 'rent_locked')
    check(await req.db!.from('debts').delete().eq('id', id).select('id').single())
    res.status(204).end()
  })

  return router
}