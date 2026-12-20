import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { Debt, DebtInput } from '../../src/lib/api'
import {
  debtSummary,
  installmentNumberFromRemaining,
  remainingFromInstallmentNumber,
} from '../../src/lib/debt'
import { toCents } from '../../src/lib/rates'
import { formatMoney } from '../../src/lib/timesheet'
import { Button } from '../button/button'
import { DatePicker } from '../date_picker/date_picker'
import { MoneyField } from '../input/money_field'
import { TextInput } from '../input/text_input'
import { Modal } from '../modal/modal'
import { SectionTagPicker } from './section_tag_picker'
import { Tabs } from '../tabs/tabs'

type DebtFormProps = {
  open: boolean
  initial?: Debt | null
  sectionSuggestions?: DebtInput['section'][]
  onClose: () => void
  onSave: (body: DebtInput) => Promise<void>
  onDelete?: () => Promise<void>
}

function Stepper({
  value,
  min,
  max,
  onChange,
}: {
  value: number
  min: number
  max: number
  onChange: (n: number) => void
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#27272A] text-lg text-[#F4F4F5] disabled:opacity-40"
      >
        −
      </button>
      <span className="min-w-[2.5rem] text-center text-lg font-semibold text-[#F4F4F5]">{value}</span>
      <button
        type="button"
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#27272A] text-lg text-[#F4F4F5] disabled:opacity-40"
      >
        +
      </button>
    </div>
  )
}

export function DebtForm({ open, initial, sectionSuggestions = [], onClose, onSave, onDelete }: DebtFormProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })

  const [name, setName] = useState(initial?.name ?? '')
  const [section, setSection] = useState<DebtInput['section']>(initial?.section ?? null)
  const [total, setTotal] = useState(initial?.total ?? 0)
  const [installments, setInstallments] = useState(initial?.installments ?? 4)
  const [currentInstallment, setCurrentInstallment] = useState(() =>
    initial
      ? installmentNumberFromRemaining(initial.installments, initial.remaining)
      : 1,
  )
  const [interval, setInterval] = useState<Debt['interval']>(initial?.interval ?? 'fortnightly')
  const [nextDueDate, setNextDueDate] = useState(initial?.nextDueDate ?? '')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<'validation' | 'saveError' | null>(null)

  const recentSections = useMemo(
    () =>
      sectionSuggestions.filter(
        (s): s is NonNullable<typeof s> => s !== null && Boolean(s.name && s.color),
      ),
    [sectionSuggestions],
  )

  const summary = useMemo(() => {
    const totalCents = toCents(total)
    if (totalCents <= 0 || installments < 1 || !nextDueDate) return null
    return debtSummary({
      totalCents,
      installments,
      currentInstallment,
      interval,
      nextDueDate,
    })
  }, [total, installments, currentInstallment, interval, nextDueDate])

  const title = initial ? t('debt.editTitle') : t('debt.addTitle')

  function clampInstallment(n: number, max: number) {
    return Math.min(Math.max(1, Math.floor(n)), max)
  }

  function onInstallmentsChange(n: number) {
    const next = Math.max(1, Math.min(240, n))
    setInstallments(next)
    setCurrentInstallment((prev) => clampInstallment(prev, next))
  }

  async function submit() {
    const trimmed = name.trim()
    const inst = Math.max(1, Math.floor(installments))
    const rem = remainingFromInstallmentNumber(inst, currentInstallment)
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
        section,
      })
      onClose()
    } catch {
      setError('saveError')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!onDelete) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onDelete()
      onClose()
    } catch {
      setError('saveError')
    } finally {
      setSaving(false)
      setConfirmDelete(false)
    }
  }

  const footer = (
    <div className="flex items-center justify-between gap-3">
      {initial && onDelete ? (
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleDelete()}
          className="min-h-11 px-2 text-sm text-[#A1A1AA] hover:text-[#EF4444] disabled:opacity-50"
        >
          {confirmDelete ? t('debt.deleteDebtConfirm') : t('debt.deleteDebt')}
        </button>
      ) : (
        <button type="button" onClick={onClose} className="min-h-11 px-2 text-sm text-[#A1A1AA]">
          {t('calendar.close')}
        </button>
      )}
      <Button disabled={saving} className="min-h-11" onClick={() => void submit()}>
        {initial ? t('debt.saveChanges') : t('debt.addDebt')}
      </Button>
    </div>
  )

  return (
    <Modal open={open} ariaLabel={title} onClose={onClose} footer={footer}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-semibold text-[#F4F4F5]">{title}</h2>
      </div>

      <div className="mt-4 space-y-4">
        <TextInput label={t('debt.name')} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />

        <SectionTagPicker value={section} onChange={setSection} recent={recentSections} />

        <MoneyField label={t('debt.total')} value={total} onChange={setTotal} />

        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-[#A1A1AA]">{t('debt.installmentsTotal')}</span>
          <Stepper value={installments} min={1} max={240} onChange={onInstallmentsChange} />
        </div>

        <DatePicker label={t('debt.dueDate')} value={nextDueDate} onChange={setNextDueDate} />

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-[#A1A1AA]">{t('debt.dueInstallment')}</span>
          <div className="flex items-center gap-2">
            <Stepper
              value={currentInstallment}
              min={1}
              max={installments}
              onChange={(n) => setCurrentInstallment(n)}
            />
            <span className="text-sm text-[#71717A]">
              {t('debt.dueInstallmentOf', { total: installments })}
            </span>
          </div>
        </div>

        <div>
          <span className="mb-2 block text-sm text-[#A1A1AA]">{t('debt.repeatEvery')}</span>
          <Tabs
            stretch
            value={interval}
            onChange={(v) => setInterval(v as Debt['interval'])}
            items={[
              { value: 'weekly', label: t('debt.interval.weekly') },
              { value: 'fortnightly', label: t('debt.interval.fortnightly') },
              { value: 'monthly', label: t('debt.interval.monthly') },
            ]}
          />
        </div>

        {summary ? (
          <div className="rounded-xl border border-[#27272A] bg-[#09090B] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#52525B]">{t('debt.reviewTitle')}</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewPerInstallment')}</dt>
                <dd className="font-medium text-[#F4F4F5]">${formatMoney(summary.perInstallmentCents / 100)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewTotalLeft')}</dt>
                <dd className="font-semibold text-[#C8E664]">${formatMoney(summary.totalLeftCents / 100)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewInstallmentsLeft')}</dt>
                <dd className="text-[#F4F4F5]">{summary.installmentsLeft}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewNextPayment')}</dt>
                <dd className="text-[#F4F4F5]">
                  {dateFmt.format(new Date(summary.nextPaymentDate + 'T12:00:00'))}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewLastPayment')}</dt>
                <dd className="text-[#F4F4F5]">
                  {dateFmt.format(new Date(summary.lastPaymentDate + 'T12:00:00'))}
                </dd>
              </div>
            </dl>
            {summary.alreadyPaidCount > 0 ? (
              <p className="mt-3 text-xs text-[#71717A]">
                {t('debt.reviewAlreadyPaid', { count: summary.alreadyPaidCount })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="mt-3 text-sm text-[#EF4444]" role="alert">
          {t(`debt.${error}`)}
        </p>
      ) : null}
    </Modal>
  )
}