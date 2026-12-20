import { Router } from 'express'
import { z } from 'zod'
import { AppError, check } from '../errors'
import { debtFromRow } from '../mappers'

const idParam = z.string().uuid()

const intervalSchema = z.enum(['weekly', 'fortnightly', 'monthly'])

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/)

const debtInput = z
  .object({
    name: z.string().trim().min(1).max(80),
    totalCents: z.number().int().min(1).max(100_000_000),
    installments: z.number().int().min(1).max(240),
    remaining: z.number().int().min(1).max(240),
    interval: intervalSchema,
    nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    sectionName: z.string().trim().min(1).max(40).nullable().optional(),
    sectionColor: hexColor.nullable().optional(),
  })
  .refine((body) => body.remaining <= body.installments, {
    message: 'remaining_lte_installments',
    path: ['remaining'],
  })
  .refine(
    (body) => {
      const name = body.sectionName ?? null
      const color = body.sectionColor ?? null
      return (name === null && color === null) || (name !== null && color !== null)
    },
    { message: 'section_pair', path: ['sectionName'] },
  )

function sectionColumns(body: z.infer<typeof debtInput>) {
  const name = body.sectionName ?? null
  const color = body.sectionColor ?? null
  return { section_name: name, section_color: color }
}

export function debtsRouter(): Router {
  const router = Router()

  router.get('/debts', async (req, res) => {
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
    const row = check(
      await req
        .db!.from('debts')
        .insert({
          user_id: req.user!.id,
          name: body.name,
          total_cents: body.totalCents,
          installments: body.installments,
          remaining: body.remaining,
          due_interval: body.interval,
          next_due_date: body.nextDueDate,
          ...sectionColumns(body),
        })
        .select('*')
        .single(),
    )
    res.status(201).json({ debt: debtFromRow(row) })
  })

  router.patch('/debts/:id', async (req, res) => {
    const id = idParam.parse(req.params.id)
    const body = debtInput.parse(req.body)
    const existing = check(
      await req.db!.from('debts').select('paid_installments').eq('id', id).maybeSingle(),
    )
    if (!existing) throw new AppError(404, 'not_found')
    const trimmedPaid = debtFromRow(existing).paidInstallments.filter((n) => n <= body.installments)
    const updated = check(
      await req
        .db!.from('debts')
        .update({
          name: body.name,
          total_cents: body.totalCents,
          installments: body.installments,
          remaining: body.remaining,
          due_interval: body.interval,
          next_due_date: body.nextDueDate,
          paid_installments: trimmedPaid,
          ...sectionColumns(body),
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
        installment: z.number().int().min(1).max(240),
        paid: z.boolean(),
      })
      .parse(req.body)
    const row = check(await req.db!.from('debts').select('*').eq('id', id).maybeSingle())
    if (!row) throw new AppError(404, 'not_found')
    const debt = debtFromRow(row)
    if (installment > debt.installments) throw new AppError(400, 'invalid_request')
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
    check(await req.db!.from('debts').delete().eq('id', id).select('id').single())
    res.status(204).end()
  })

  return router
}