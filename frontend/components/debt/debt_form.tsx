import { cadenceFromLegacyInterval } from '@my-pay/engine'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { Debt, DebtCadence, DebtInput, DebtSection } from '../../src/lib/api'
import { apiErrorCode, apiErrorI18nKey, type DebtFormErrorKey } from '../../src/lib/debtFormErrors'
import { debtSummary, dueDateForInstallment, scheduleFromStart, startDateFromDebt } from '../../src/lib/debt'
import { toCents } from '../../src/lib/rates'
import { formatMoney, startOfDay, toIsoDate } from '../../src/lib/timesheet'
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
  rentMode?: boolean
  sectionSuggestions?: DebtSection[]
  onClose: () => void
  onSave: (body: DebtInput) => Promise<void>
  onDelete?: () => Promise<void>
}

function IntStepper({
  value,
  min,
  max,
  onChange,
  ariaLabel,
}: {
  value: number
  min: number
  max: number
  onChange: (n: number) => void
  ariaLabel: string
}) {
  const [text, setText] = useState(String(value))
  const [focused, setFocused] = useState(false)

  function commit(raw: string) {
    const digits = raw.replace(/\D/g, '')
    if (digits === '') {
      onChange(min)
      setText(String(min))
      return
    }
    const n = Math.min(max, Math.max(min, Number.parseInt(digits, 10)))
    onChange(n)
    setText(String(n))
  }

  function step(delta: number) {
    const next = Math.min(max, Math.max(min, value + delta))
    onChange(next)
    setText(String(next))
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={value <= min}
        onClick={() => step(-1)}
        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#27272A] text-lg text-[#F4F4F5] disabled:opacity-40"
        aria-label={`${ariaLabel} decrease`}
      >
        −
      </button>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel}
        value={focused ? text : String(value)}
        onFocus={() => {
          setFocused(true)
          setText(String(value))
        }}
        onBlur={() => {
          setFocused(false)
          commit(text)
        }}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '')
          setText(digits)
        }}
        className="h-11 w-14 rounded-lg border border-[#27272A] bg-[#09090B] text-center text-lg font-semibold text-[#F4F4F5] tabular-nums focus:border-[#C8E664] focus:outline-none focus:ring-1 focus:ring-[#C8E664]"
      />
      <button
        type="button"
        disabled={value >= max}
        onClick={() => step(1)}
        className="flex h-11 w-11 items-center justify-center rounded-lg border border-[#27272A] text-lg text-[#F4F4F5] disabled:opacity-40"
        aria-label={`${ariaLabel} increase`}
      >
        +
      </button>
    </div>
  )
}

function intervalToCadence(interval: Debt['interval']): DebtCadence {
  return cadenceFromLegacyInterval(interval)
}

export function DebtForm({
  open,
  initial,
  rentMode = false,
  sectionSuggestions = [],
  onClose,
  onSave,
  onDelete,
}: DebtFormProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const isRent = rentMode || initial?.kind === 'rent'

  const [debtKind, setDebtKind] = useState<'installment' | 'ongoing'>(
    initial?.kind === 'ongoing' ? 'ongoing' : 'installment',
  )
  const [name, setName] = useState(initial?.name ?? '')
  const [section, setSection] = useState(
    initial && 'section' in initial ? initial.section ?? null : null,
  )
  const [total, setTotal] = useState(initial?.total ?? 0)
  const [amount, setAmount] = useState(initial?.amount ?? initial?.total ?? 0)
  const [installments, setInstallments] = useState(initial?.installments ?? 4)
  const [interval, setInterval] = useState<Debt['interval']>(initial?.interval ?? 'fortnightly')
  const [cadenceCustom, setCadenceCustom] = useState(() =>
    Boolean(
      initial?.cadence &&
        !(
          (initial.cadence.every === 1 && initial.cadence.unit === 'week') ||
          (initial.cadence.every === 2 && initial.cadence.unit === 'week') ||
          (initial.cadence.every === 1 && initial.cadence.unit === 'month')
        ),
    ),
  )
  const [every, setEvery] = useState(initial?.cadence?.every ?? 1)
  const [unit, setUnit] = useState<DebtCadence['unit']>(initial?.cadence?.unit ?? 'week')
  const [startDate, setStartDate] = useState(() =>
    initial
      ? startDateFromDebt({
          kind: initial.kind,
          installments: initial.installments ?? 1,
          remaining: initial.remaining ?? 1,
          cadence: initial.cadence,
          interval: initial.interval,
          nextDueDate: initial.nextDueDate,
        })
      : '',
  )
  const todayIso = useMemo(() => toIsoDate(startOfDay(new Date())), [])
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [error, setError] = useState<DebtFormErrorKey | null>(null)
  const [apiCode, setApiCode] = useState<string | null>(null)
  const allowKindPick = !isRent && !initial

  function errorLabel(): string {
    if (!error) return ''
    if (error === 'errorApi') {
      const code = apiCode ?? 'internal'
      const key = apiErrorI18nKey(code)
      if (key === 'errorApiInvalid') return t('debt.errorApiInvalid')
      if (key === 'errorApiRentExists') return t('debt.errorApiRentExists')
      if (key === 'errorApiForbidden') return t('debt.errorApiForbidden')
      return t('debt.errorApi', { code })
    }
    if (error === 'errorStartDate') return t('debt.errorStartDate')
    if (error === 'errorName') return t('debt.errorName')
    if (error === 'errorAmount') return t('debt.errorAmount')
    if (error === 'errorTotal') return t('debt.errorTotal')
    return t('debt.saveError')
  }

  const recentSections = useMemo(
    () =>
      sectionSuggestions.filter(
        (s): s is NonNullable<typeof s> => s !== null && Boolean(s?.name && s?.color),
      ),
    [sectionSuggestions],
  )

  const cadence: DebtCadence = cadenceCustom ? { every, unit } : intervalToCadence(interval)

  const summary = useMemo(() => {
    if (isRent) {
      if (!startDate) return null
      return debtSummary({
        kind: 'ongoing',
        totalCents: toCents(amount) || 0,
        installments: 1,
        cadence,
        startDate,
        todayIso,
        amountCents: toCents(amount),
      })
    }
    const previewKind = allowKindPick ? debtKind : initial?.kind === 'ongoing' ? 'ongoing' : 'installment'
    if (previewKind === 'ongoing') {
      const amountCents = toCents(amount)
      if (amountCents <= 0 || !startDate) return null
      return debtSummary({
        kind: 'ongoing',
        totalCents: amountCents,
        installments: 1,
        cadence,
        startDate,
        todayIso,
        amountCents,
      })
    }
    const totalCents = toCents(total)
    if (totalCents <= 0 || installments < 1 || !startDate) return null
    return debtSummary({
      kind: 'installment',
      totalCents,
      installments,
      cadence,
      startDate,
      todayIso,
    })
  }, [isRent, debtKind, initial?.kind, allowKindPick, total, amount, installments, cadence, startDate, todayIso])

  const schedulePreview = useMemo(() => {
    const previewKind = allowKindPick ? debtKind : initial?.kind === 'ongoing' ? 'ongoing' : 'installment'
    if (!startDate || installments < 1 || previewKind !== 'installment') return []
    const debt = scheduleFromStart({
      kind: 'installment',
      totalCents: toCents(total) || 1,
      installments,
      amountCents: 0,
      cadence,
      startDate,
    })
    const dates: string[] = []
    for (let k = 0; k < installments; k++) dates.push(dueDateForInstallment(debt, k))
    return dates
  }, [startDate, installments, cadence, total, debtKind, initial?.kind, allowKindPick])

  const title = isRent
    ? t('debt.rentTitle')
    : initial
      ? t('debt.editTitle')
      : t('debt.addTitle')

  function clearError() {
    setError(null)
    setApiCode(null)
  }

  async function submit() {
    clearError()
    const effectiveKind =
      initial?.kind === 'ongoing' ? 'ongoing' : initial?.kind === 'installment' ? 'installment' : debtKind

    if (!startDate) {
      setError('errorStartDate')
      return
    }

    if (isRent) {
      setSaving(true)
      try {
        await onSave({
          kind: 'rent',
          amount,
          nextDueDate: startDate,
          cadence,
        })
        onClose()
      } catch (err) {
        setApiCode(apiErrorCode(err))
        setError('errorApi')
      } finally {
        setSaving(false)
      }
      return
    }

    if (effectiveKind === 'ongoing') {
      const trimmed = name.trim()
      if (!trimmed) {
        setError('errorName')
        return
      }
      if (amount <= 0) {
        setError('errorAmount')
        return
      }
    } else {
      const trimmed = name.trim()
      if (!trimmed) {
        setError('errorName')
        return
      }
      if (total <= 0) {
        setError('errorTotal')
        return
      }
    }

    setSaving(true)
    try {
      if (effectiveKind === 'ongoing') {
        await onSave({
          kind: 'ongoing',
          name: name.trim(),
          amount,
          nextDueDate: startDate,
          cadence,
          section,
        })
      } else {
        const inst = Math.max(1, Math.floor(installments))
        await onSave({
          kind: 'installment',
          name: name.trim(),
          total,
          installments: inst,
          remaining: inst,
          nextDueDate: startDate,
          cadence,
          section,
        })
      }
      onClose()
    } catch (err) {
      setApiCode(apiErrorCode(err))
      setError('errorApi')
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
    clearError()
    try {
      await onDelete()
      onClose()
    } catch (err) {
      setApiCode(apiErrorCode(err))
      setError('errorApi')
    } finally {
      setSaving(false)
      setConfirmDelete(false)
    }
  }

  const footer = (
    <div className="flex items-center justify-between gap-3">
      {initial && onDelete && !isRent ? (
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleDelete()}
          className="min-h-11 px-2 text-sm font-medium text-[#EF4444] hover:text-[#F87171] disabled:opacity-50"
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

      {error ? (
        <p className="mt-3 rounded-lg border border-[#EF4444]/40 bg-[#2a1212] px-3 py-2 text-sm text-[#EF4444]" role="alert">
          {errorLabel()}
        </p>
      ) : null}

      <div className="mt-4 space-y-4">
        {allowKindPick ? (
          <Tabs
            stretch
            value={debtKind}
            onChange={(v) => {
              clearError()
              setDebtKind(v as 'installment' | 'ongoing')
            }}
            items={[
              { value: 'installment', label: t('debt.kindInstallment') },
              { value: 'ongoing', label: t('debt.kindOngoing') },
            ]}
          />
        ) : null}

        {!isRent && !allowKindPick && initial ? (
          <p className="text-xs font-medium uppercase tracking-wide text-[#71717A]">
            {initial.kind === 'ongoing' ? t('debt.kindOngoing') : t('debt.kindInstallment')}
          </p>
        ) : null}

        {!isRent && (allowKindPick ? debtKind : initial?.kind) === 'ongoing' ? (
          <p className="rounded-lg border border-[#27272A] bg-[#121212] px-3 py-2 text-sm text-[#A1A1AA]">
            {t('debt.ongoingHint')}
          </p>
        ) : null}

        {!isRent ? (
          <TextInput
            label={t('debt.name')}
            value={name}
            onChange={(e) => {
              clearError()
              setName(e.target.value)
            }}
            maxLength={80}
          />
        ) : (
          <p className="text-sm text-[#A1A1AA]">{t('debt.rentHint')}</p>
        )}

        {!isRent ? <SectionTagPicker value={section} onChange={setSection} recent={recentSections} /> : null}

        {(allowKindPick ? debtKind : initial?.kind ?? 'installment') === 'installment' && !isRent ? (
          <MoneyField
            label={t('debt.total')}
            value={total}
            onChange={(v) => {
              clearError()
              setTotal(v)
            }}
          />
        ) : !isRent ? (
          <MoneyField
            label={t('debt.amountPerPayment')}
            value={amount}
            onChange={(v) => {
              clearError()
              setAmount(v)
            }}
          />
        ) : (
          <MoneyField label={t('debt.amountPerPayment')} value={amount} onChange={setAmount} />
        )}

        {(allowKindPick ? debtKind : initial?.kind ?? 'installment') === 'installment' && !isRent ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-[#A1A1AA]">{t('debt.installmentsTotal')}</span>
            <IntStepper
              value={installments}
              min={1}
              max={240}
              onChange={(n) => setInstallments(Math.max(1, Math.min(240, n)))}
              ariaLabel={t('debt.installmentsTotal')}
            />
          </div>
        ) : null}

        <DatePicker label={t('debt.startDate')} value={startDate} onChange={setStartDate} />
        <p className="-mt-2 text-xs text-[#71717A]">{t('debt.startDateHint')}</p>

        <div>
          <span className="mb-2 block text-sm text-[#A1A1AA]">{t('debt.repeatEvery')}</span>
          {!cadenceCustom ? (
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
          ) : null}
          <button
            type="button"
            className="mt-2 text-xs text-[#C8E664] hover:underline"
            onClick={() => setCadenceCustom((v) => !v)}
          >
            {cadenceCustom ? t('debt.cadenceUsePresets') : t('debt.cadenceCustomize')}
          </button>
          {cadenceCustom ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="text-sm text-[#A1A1AA]">{t('debt.cadenceEvery')}</span>
              <IntStepper value={every} min={1} max={365} onChange={setEvery} ariaLabel={t('debt.cadenceEvery')} />
              <select
                value={unit}
                onChange={(e) => setUnit(e.target.value as DebtCadence['unit'])}
                className="rounded-lg border border-[#27272A] bg-[#09090B] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                <option value="day">{t('debt.unit.day')}</option>
                <option value="week">{t('debt.unit.week')}</option>
                <option value="month">{t('debt.unit.month')}</option>
                <option value="year">{t('debt.unit.year')}</option>
              </select>
            </div>
          ) : null}
        </div>

        {summary ? (
          <div className="rounded-xl border border-[#27272A] bg-[#09090B] p-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-[#52525B]">{t('debt.reviewTitle')}</p>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewPerInstallment')}</dt>
                <dd className="font-medium text-[#F4F4F5]">${formatMoney(summary.perInstallmentCents / 100)}</dd>
              </div>
              {(allowKindPick ? debtKind : initial?.kind ?? 'installment') === 'installment' && !isRent ? (
                <>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#71717A]">{t('debt.reviewTotalLeft')}</dt>
                    <dd className="font-semibold text-[#C8E664]">${formatMoney(summary.totalLeftCents / 100)}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#71717A]">{t('debt.reviewInstallmentsLeft')}</dt>
                    <dd className="text-[#F4F4F5]">{summary.installmentsLeft}</dd>
                  </div>
                </>
              ) : null}
              <div className="flex justify-between gap-3">
                <dt className="text-[#71717A]">{t('debt.reviewNextPayment')}</dt>
                <dd className="text-[#F4F4F5]">
                  {dateFmt.format(new Date(summary.nextPaymentDate + 'T12:00:00'))}
                </dd>
              </div>
              {(allowKindPick ? debtKind : initial?.kind ?? 'installment') === 'installment' && !isRent ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-[#71717A]">{t('debt.reviewLastPayment')}</dt>
                  <dd className="text-[#F4F4F5]">
                    {dateFmt.format(new Date(summary.lastPaymentDate + 'T12:00:00'))}
                  </dd>
                </div>
              ) : null}
            </dl>
            {schedulePreview.length > 0 ? (
              <ul className="mt-3 max-h-32 space-y-1 overflow-y-auto border-t border-[#27272A] pt-3 text-xs text-[#A1A1AA]">
                {schedulePreview.map((iso, index) => (
                  <li key={iso + index} className="flex justify-between gap-2">
                    <span>{t('debt.scheduleLine', { n: index + 1, total: installments })}</span>
                    <span className="text-[#E4E4E7]">{dateFmt.format(new Date(iso + 'T12:00:00'))}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>

    </Modal>
  )
}