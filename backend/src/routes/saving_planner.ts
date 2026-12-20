import {
  applyCheckin,
  disposableCents,
  recommendTiers,
  tierAmount,
  type SavingTierMode,
} from '@my-pay/engine'
import { Router } from 'express'
import { z } from 'zod'
import { check } from '../errors'

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const modeSchema = z.enum(['t10', 't15', 't20', 'warm1', 'warm2', 'warm3', 'custom'])

const planBody = z
  .object({
    mode: modeSchema,
    customCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
    netCents: z.number().int().min(0).max(100_000_000),
    fixedCents: z.number().int().min(0).max(100_000_000),
  })
  .refine((b) => b.mode !== 'custom' || (b.customCents != null && b.customCents >= 0), {
    message: 'custom_required',
    path: ['customCents'],
  })

function savingPlanFromRow(row: Record<string, unknown>) {
  return {
    payday: String(row.payday).slice(0, 10),
    mode: row.mode as SavingTierMode,
    customCents: row.custom_cents == null ? null : Number(row.custom_cents),
    leftoverCents: row.leftover_cents == null ? null : Number(row.leftover_cents),
    checkinOn: row.checkin_on == null ? null : String(row.checkin_on).slice(0, 10),
    netCents: Number(row.net_cents ?? 0),
    fixedCents: Number(row.fixed_cents ?? 0),
    savingCents: Number(row.saving_cents ?? 0),
  }
}

function stateFromRow(row: Record<string, unknown> | null) {
  if (!row) return { spendEmaCents: 0, checkins: 0 }
  return {
    spendEmaCents: Number(row.spend_ema_cents ?? 0),
    checkins: Number(row.checkins ?? 0),
  }
}

export function savingPlannerRouter(): Router {
  const router = Router()

  router.get('/saving-planner', async (req, res) => {
    const stateRow = check(
      await req.db!.from('saving_state').select('*').maybeSingle(),
    )
    const planRows =
      check(
        await req
          .db!.from('saving_plans')
          .select('*')
          .order('payday', { ascending: false })
          .limit(6),
      ) ?? []
    const state = stateFromRow(stateRow)
    res.json({
      state,
      plans: planRows.map(savingPlanFromRow),
    })
  })

  router.put('/saving-plans/:payday', async (req, res) => {
    const payday = isoDate.parse(req.params.payday)
    const body = planBody.parse(req.body)
    const stateRow = check(
      await req.db!.from('saving_state').select('*').maybeSingle(),
    )
    const state = stateFromRow(stateRow)
    const disposable = disposableCents(body.netCents, body.fixedCents)
    const savingCents = tierAmount(disposable, body.mode, state, body.customCents ?? undefined)

    const row = check(
      await req
        .db!.from('saving_plans')
        .upsert(
          {
            user_id: req.user!.id,
            payday,
            mode: body.mode,
            custom_cents: body.mode === 'custom' ? body.customCents : null,
            net_cents: body.netCents,
            fixed_cents: body.fixedCents,
            saving_cents: savingCents,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,payday' },
        )
        .select('*')
        .single(),
    )
    const tiers = recommendTiers(disposable, state)
    res.json({ plan: savingPlanFromRow(row), tiers, disposableCents: disposable })
  })

  router.put('/saving-plans/:payday/checkin', async (req, res) => {
    const payday = isoDate.parse(req.params.payday)
    const body = z
      .object({
        mode: modeSchema,
        customCents: z.number().int().min(0).max(100_000_000).nullable().optional(),
        leftoverCents: z.number().int().min(-100_000_000).max(100_000_000),
        checkinOn: isoDate,
        netCents: z.number().int().min(0).max(100_000_000),
        fixedCents: z.number().int().min(0).max(100_000_000),
        periodStart: isoDate,
        periodEnd: isoDate,
      })
      .parse(req.body)

    const stateRow = check(
      await req.db!.from('saving_state').select('*').maybeSingle(),
    )
    const prev = stateFromRow(stateRow)
    const disposable = disposableCents(body.netCents, body.fixedCents)
    const savingCents = tierAmount(disposable, body.mode, prev, body.customCents ?? undefined)
    const result = applyCheckin({
      state: prev,
      disposableCents: disposable,
      savingCents,
      leftoverCents: body.leftoverCents,
      periodStartIso: body.periodStart,
      periodEndIso: body.periodEnd,
      checkinIso: body.checkinOn,
    })

    if (!result.skipped) {
      check(
        await req.db!.rpc('submit_saving_checkin', {
          p_payday: payday,
          p_mode: body.mode,
          p_custom_cents: body.mode === 'custom' ? body.customCents : null,
          p_leftover_cents: body.leftoverCents,
          p_checkin_on: body.checkinOn,
          p_net_cents: body.netCents,
          p_fixed_cents: body.fixedCents,
          p_saving_cents: savingCents,
          p_spend_ema_cents: result.state.spendEmaCents,
          p_checkins: result.state.checkins,
        }),
      )
    } else {
      check(
        await req
          .db!.from('saving_plans')
          .upsert(
            {
              user_id: req.user!.id,
              payday,
              mode: body.mode,
              custom_cents: body.mode === 'custom' ? body.customCents : null,
              leftover_cents: body.leftoverCents,
              checkin_on: body.checkinOn,
              net_cents: body.netCents,
              fixed_cents: body.fixedCents,
              saving_cents: savingCents,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'user_id,payday' },
          ),
      )
    }

    const planRow = check(
      await req.db!.from('saving_plans').select('*').eq('payday', payday).maybeSingle(),
    )
    const nextState = result.skipped ? prev : result.state
    const tiers = recommendTiers(disposable, nextState)
    res.json({
      state: nextState,
      plan: planRow ? savingPlanFromRow(planRow) : null,
      tiers,
      disposableCents: disposable,
      skipped: result.skipped,
    })
  })

  return router
}