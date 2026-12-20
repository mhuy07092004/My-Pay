import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { recommendTiers } from '@my-pay/engine'
import type { SavingPlannerState, SavingTierMode } from '../../src/lib/api'
import { formatMoney } from '../../src/lib/timesheet'
import { Button } from '../button/button'
import { MoneyField } from '../input/money_field'

type SavingCheckinBannerProps = {
  open: boolean
  paydayLabel: string
  planMode: SavingTierMode | null
  customCents: number | null
  disposableCents: number
  state: SavingPlannerState
  needsPlan: boolean
  onSaveCheckin: (leftoverDollars: number) => Promise<void>
}

export function SavingCheckinBanner({
  open,
  paydayLabel,
  planMode,
  disposableCents,
  state,
  needsPlan,
  onSaveCheckin,
}: SavingCheckinBannerProps) {
  const { t } = useTranslation()
  const [leftover, setLeftover] = useState(0)
  const [saving, setSaving] = useState(false)

  if (!open) return null

  const tiers = recommendTiers(disposableCents, state)

  return (
    <div className="mb-4 rounded-xl border border-[#C8E664]/40 bg-[#1A1F0D] p-4">
      <h2 className="text-sm font-semibold text-[#C8E664]">{t('debt.checkinTitle')}</h2>
      <p className="mt-1 text-sm text-[#A1A1AA]">
        {needsPlan
          ? t('debt.checkinPickPlan', { date: paydayLabel })
          : t('debt.checkinBody', { date: paydayLabel })}
      </p>
      {needsPlan ? null : (
        <div className="mt-3 space-y-3">
          <MoneyField
            label={t('debt.checkinLeftover')}
            value={leftover}
            onChange={setLeftover}
            allowNegative
          />
          <Button
            type="button"
            size="sm"
            disabled={saving || !planMode}
            onClick={() => {
              setSaving(true)
              void onSaveCheckin(leftover).finally(() => setSaving(false))
            }}
          >
            {t('debt.checkinSave')}
          </Button>
        </div>
      )}
      {state.checkins > 0 && tiers.length > 0 ? (
        <p className="mt-3 text-xs text-[#71717A]">
          {t('debt.checkinHint', {
            amount: formatMoney(tiers[tiers.length - 1].amountCents / 100),
          })}
        </p>
      ) : null}
    </div>
  )
}