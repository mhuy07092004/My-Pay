import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { bpsFromAmount, type SavingTierMode } from '@my-pay/engine'
import type { SavingTier } from '../../src/lib/api'
import { formatMoney } from '../../src/lib/timesheet'
import { MoneyField } from '../input/money_field'

type SavingPanelProps = {
  disposableCents: number
  tiers: SavingTier[]
  selectedMode: SavingTierMode | null
  savingCents: number
  onSelect: (mode: SavingTierMode, customCents?: number) => void
}

export function SavingPanel({ disposableCents, tiers, selectedMode, savingCents, onSelect }: SavingPanelProps) {
  const { t } = useTranslation()
  const [customOpen, setCustomOpen] = useState(selectedMode === 'custom')
  const [customAmount, setCustomAmount] = useState(
    selectedMode === 'custom' ? savingCents / 100 : 0,
  )

  if (disposableCents <= 0) {
    return <p className="text-sm text-[#71717A]">{t('debt.savingsUnavailable')}</p>
  }

  const customBps =
    customAmount > 0 ? bpsFromAmount(disposableCents, Math.round(customAmount * 100)) : 0
  const customPct = (customBps / 100).toFixed(1)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {tiers.map((tier) => (
          <button
            key={tier.mode}
            type="button"
            onClick={() => {
              setCustomOpen(false)
              onSelect(tier.mode)
            }}
            className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              selectedMode === tier.mode
                ? 'border-[#C8E664] bg-[#2A3018] text-[#C8E664]'
                : 'border-[#27272A] text-[#E4E4E7] hover:border-[#3F3F46]'
            }`}
          >
            ${formatMoney(tier.amountCents / 100)}
            <span className="ml-1 text-xs text-[#71717A]">({(tier.bps / 100).toFixed(0)}%)</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => setCustomOpen((v) => !v)}
          className={`rounded-lg border px-3 py-2 text-sm font-medium ${
            selectedMode === 'custom'
              ? 'border-[#C8E664] bg-[#2A3018] text-[#C8E664]'
              : 'border-[#27272A] text-[#E4E4E7] hover:border-[#3F3F46]'
          }`}
        >
          {t('debt.savingsCustom')}
        </button>
      </div>
      {customOpen ? (
        <div className="space-y-2">
          <MoneyField label={t('debt.savingsCustomAmount')} value={customAmount} onChange={setCustomAmount} />
          {customAmount > 0 ? (
            <p className="text-xs text-[#71717A]">{t('debt.savingsCustomPct', { pct: customPct })}</p>
          ) : null}
          <button
            type="button"
            onClick={() => onSelect('custom', Math.round(customAmount * 100))}
            className="text-sm font-medium text-[#C8E664] hover:underline"
          >
            {t('debt.savingsApplyCustom')}
          </button>
        </div>
      ) : null}
      {selectedMode && savingCents > 0 ? (
        <p className="text-xs text-[#A1A1AA]">
          {t('debt.savingsSelected', { amount: formatMoney(savingCents / 100) })}
        </p>
      ) : null}
    </div>
  )
}