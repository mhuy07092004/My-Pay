import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Debt } from '../../src/lib/api'
import { installmentCents } from '../../src/lib/debt'
import { MoneyField } from '../input/money_field'
import { TextInput } from '../input/text_input'
import { Select } from '../select/select'
import { DatePicker } from '../date_picker/date_picker'

type DebtFormProps = {
  open: boolean
  initial?: Debt | null
  onClose: () => void
  onSave: (body: {
    name: string
    total: number
    installments: number
    remaining: number
    interval: Debt['interval']
    nextDueDate: string
  }) => Promise<void>
}

export function DebtForm({ open, initial, onClose, onSave }: DebtFormProps) {
  const { t } = useTranslation()
  const [name, setName] = useState(initial?.name ?? '')
  const [total, setTotal] = useState(initial?.total ?? 0)
  const [installments, setInstallments] = useState(initial?.installments ?? 4)
  const [remaining, setRemaining] = useState(initial?.remaining ?? initial?.installments ?? 4)
  const [interval, setInterval] = useState<Debt['interval']>(initial?.interval ?? 'fortnightly')
  const [nextDueDate, setNextDueDate] = useState(initial?.nextDueDate ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'validation' | 'saveError' | null>(null)

  const previewCents = useMemo(() => {
    if (total <= 0 || installments < 1) return 0
    return installmentCents(
      { totalCents: Math.round(total * 100), installments },
      1,
    )
  }, [total, installments])

  if (!open) return null

  async function submit() {
    const trimmed = name.trim()
    const inst = Math.max(1, Math.floor(installments))
    const rem = Math.min(Math.max(1, Math.floor(remaining)), inst)
    if (!trimmed || total <= 0 || !nextDueDate) {
      setError('validation')
      return
    }
    setError(null)
    setSaving(true)
    try {
      await onSave({
        name: trimmed,
        total,
        installments: inst,
        remaining: rem,
        interval,
        nextDueDate,
      })
      onClose()
    } catch {
      setError('saveError')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-label={initial ? t('debt.editTitle') : t('debt.addTitle')}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[92vh] overflow-y-auto rounded-t-2xl border border-[#27272A] bg-[#18181B] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl md:inset-auto md:top-1/2 md:left-1/2 md:w-[28rem] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-lg font-semibold text-[#F4F4F5]">
            {initial ? t('debt.editTitle') : t('debt.addTitle')}
          </h2>
          <button type="button" onClick={onClose} className="text-sm text-[#71717A]">
            {t('calendar.close')}
          </button>
        </div>
        <div className="mt-4 space-y-4">
          <TextInput label={t('debt.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          <MoneyField label={t('debt.total')} value={total} onChange={setTotal} />
          <TextInput
            label={t('debt.installments')}
            value={String(installments)}
            onChange={(e) => {
              const n = Math.max(1, Math.min(240, Number(e.target.value) || 1))
              setInstallments(n)
              if (remaining > n) setRemaining(n)
            }}
            inputMode="numeric"
          />
          <Select
            label={t('debt.intervalLabel')}
            value={interval}
            onChange={(v) => setInterval(v as Debt['interval'])}
            options={[
              { value: 'weekly', label: t('debt.interval.weekly') },
              { value: 'fortnightly', label: t('debt.interval.fortnightly') },
              { value: 'monthly', label: t('debt.interval.monthly') },
            ]}
          />
          <DatePicker label={t('debt.nextDueDate')} value={nextDueDate} onChange={setNextDueDate} />
          <TextInput
            label={t('debt.remaining')}
            value={String(remaining)}
            onChange={(e) => {
              const n = Math.max(1, Math.min(installments, Number(e.target.value) || 1))
              setRemaining(n)
            }}
            inputMode="numeric"
          />
          <p className="text-xs text-[#71717A]">{t('debt.remainingHint')}</p>
        </div>
        {previewCents > 0 ? (
          <p className="mt-3 text-sm text-[#A1A1AA]">
            {t('debt.perInstallment', { amount: (previewCents / 100).toFixed(2) })}
          </p>
        ) : null}
        {error ? <p className="mt-2 text-sm text-[#EF4444]">{t(`debt.${error}`)}</p> : null}
        <button
          type="button"
          disabled={saving}
          onClick={() => void submit()}
          className="mt-4 min-h-11 w-full rounded-lg bg-[#C8E664] text-sm font-semibold text-black disabled:opacity-50"
        >
          {t('debt.save')}
        </button>
      </div>
    </>
  )
}