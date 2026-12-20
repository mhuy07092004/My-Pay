import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePayData } from '../../src/context/PayDataContext'
import type { SavedRate } from '../../src/lib/rates'
import { Button } from '../button/button'
import { RateForm } from './rate_form'

async function syncPrimary(
  setPrimary: (id: string) => Promise<void>,
  active: SavedRate[],
  before: SavedRate | undefined,
  after: SavedRate,
) {
  if (after.isPrimary && !before?.isPrimary) {
    await setPrimary(after.id)
    return
  }
  if (!after.isPrimary && before?.isPrimary) {
    const other = active.find((rate) => rate.id !== after.id)
    if (other) await setPrimary(other.id)
  }
}

export function RatesCard() {
  const { t } = useTranslation()
  const { rates, addRate, updateRate, removeRate, setPrimary } = usePayData()
  const [adding, setAdding] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const active = rates.filter((rate) => !rate.archived)

  return (
    <section className="rounded-xl border border-[#27272A] bg-[#18181B] p-4 sm:p-6">
      <h2 className="text-lg font-semibold tracking-tight">
        {t('settings.rates.title')}
      </h2>
      <p className="mt-1 text-xs text-[#71717A]">{t('settings.rates.primaryHint')}</p>

      <ul className="mt-4 space-y-2">
        {active.map((rate) => (
          <li key={rate.id}>
            <div className="flex flex-col gap-2 rounded-lg border border-[#27272A] bg-[#09090B] px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className="flex min-w-0 flex-wrap items-center gap-2">
                {rate.isPrimary ? (
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#C8E664] px-3 py-1 text-sm font-semibold text-[#052E16] shadow-[0_0_0_1px_rgba(200,230,100,0.35)]">
                    <span className="truncate">{rate.name}</span>
                    <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide opacity-80">
                      {t('settings.rates.primaryBadge')}
                    </span>
                  </span>
                ) : (
                  <span className="font-medium text-[#F4F4F5]">{rate.name}</span>
                )}
                <span className="text-xs font-normal text-[#71717A]">
                  {t(rate.payCycle === 'weekly' ? 'settings.tax.weekly' : 'settings.tax.fortnightly')}
                  {rate.payDate ? ` · ${rate.payDate}` : ''}
                </span>
                {rate.claimsTaxFreeThreshold ? (
                  <span className="rounded-full bg-[#2A3018] px-2 py-0.5 text-[10px] font-semibold text-[#C8E664]">
                    {t('settings.rates.taxFreeBadge')}
                  </span>
                ) : null}
              </span>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[#A1A1AA]">
                  ${rate.pay.base.toFixed(2)}
                  {t('settings.rates.perHour')}
                </span>
                <Button
                  variant="white"
                  size="sm"
                  onClick={() => {
                    setAdding(false)
                    setConfirmId(null)
                    setEditingId(editingId === rate.id ? null : rate.id)
                  }}
                >
                  {t('settings.rates.adjust')}
                </Button>
                <Button
                  variant="white"
                  size="sm"
                  onClick={() => {
                    if (confirmId === rate.id) {
                      void removeRate(rate.id).then(() => setConfirmId(null))
                      return
                    }
                    setEditingId(null)
                    setConfirmId(rate.id)
                  }}
                >
                  {confirmId === rate.id ? t('settings.rates.deleteConfirm') : t('settings.rates.delete')}
                </Button>
              </div>
            </div>
            {editingId === rate.id ? (
              <RateForm
                initial={rate}
                onCancel={() => setEditingId(null)}
                onConfirm={async (updated) => {
                  await updateRate(updated)
                  await syncPrimary(setPrimary, active, rate, updated)
                  setEditingId(null)
                }}
              />
            ) : null}
          </li>
        ))}
      </ul>

      {adding ? (
        <RateForm
          onCancel={() => setAdding(false)}
          onConfirm={async (rate) => {
            const { id: _id, ...body } = rate
            void _id
            const created = await addRate(body)
            await syncPrimary(setPrimary, active, undefined, { ...created, isPrimary: rate.isPrimary })
            setAdding(false)
          }}
        />
      ) : (
        <Button className="mt-4" onClick={() => {
            setEditingId(null)
            setAdding(true)
          }}>
          + {t('settings.rates.add')}
        </Button>
      )}
    </section>
  )
}