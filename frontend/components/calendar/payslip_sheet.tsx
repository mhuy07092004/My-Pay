import type { PeriodResult, PublicHoliday } from '@my-pay/engine'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { PayslipInput } from '../../src/lib/api'
import { estimateShifts, type RateLookup, type TaxContext } from '../../src/lib/pay'
import { estimatedMinutes, initialPayslipInputs, reconcileHours, reconcileMoney } from '../../src/lib/payslip'
import { summaryKindLabel } from '../../src/lib/rateLabels'
import { snapshotFromRate, type SavedRate } from '../../src/lib/rates'
import { parseIsoDate, type Period } from '../../src/lib/timesheet'

type PayslipSheetProps = {
  period: Period | null
  rates: SavedRate[]
  rateOf: RateLookup
  taxContext: TaxContext
  holidays: PublicHoliday[]
  jobColor: string
  onClose: () => void
  onSave: (input: PayslipInput) => Promise<void>
}

function ComparisonHeader({ label }: { label: string }) {
  const { t } = useTranslation()
  return (
    <thead>
      <tr className="text-xs text-[#71717A]">
        <th className="pb-2 font-medium">{label}</th>
        <th className="pb-2 text-right font-medium">{t('payslip.sheet.colEstimated')}</th>
        <th className="pb-2 text-right font-medium">{t('payslip.sheet.colPayslip')}</th>
        <th className="pb-2 text-right font-medium">{t('payslip.sheet.colDiff')}</th>
      </tr>
    </thead>
  )
}

function difference(value: number | null, format: (n: number) => string) {
  return value === null ? '—' : `${value < 0 ? '−' : value > 0 ? '+' : ''}${format(Math.abs(value))}`
}

function ComparisonRow({ label, expected, diff, format, text, invalid, onChange }: {
  label: string
  expected: number
  diff: number | null
  format: (n: number) => string
  text: string
  invalid: boolean
  onChange: (value: string) => void
}) {
  return (
    <tr className="border-t border-[#27272A]">
      <th scope="row" className="py-2 pr-2 font-normal text-[#F4F4F5]">{label}</th>
      <td className="py-2 text-right tabular-nums text-[#A1A1AA]">{format(expected)}</td>
      <td className="py-2 text-right">
        <input
          inputMode="decimal"
          value={text}
          onChange={e => onChange(e.target.value)}
          aria-invalid={invalid}
          aria-label={label}
          className="w-20 rounded-lg border border-[#27272A] bg-[#09090B] px-2 py-1.5 text-right text-[#F4F4F5]"
        />
      </td>
      <td className="py-2 text-right tabular-nums text-[#A1A1AA]">{difference(diff, format)}</td>
    </tr>
  )
}

export function PayslipSheet(props: PayslipSheetProps) {
  const { period, rateOf, taxContext, holidays } = props
  if (!period) return null
  const estimate = estimateShifts(
    { start: parseIsoDate(period.start), end: parseIsoDate(period.end) },
    period.payCycle ?? 'fortnightly',
    period.shifts,
    rateOf,
    taxContext,
    holidays,
  )
  return <PayslipSheetForm key={period.id} {...props} period={period} estimate={estimate} />
}

function PayslipSheetForm({
  period,
  estimate,
  rates,
  jobColor,
  onClose,
  onSave,
}: PayslipSheetProps & { period: Period; estimate: PeriodResult }) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const estimated = useMemo(() => estimatedMinutes(estimate), [estimate])
  const saved = useMemo(() => initialPayslipInputs(period), [period])
  const [hourEdits, setHourEdits] = useState<typeof saved.hours>({})
  const [moneyEdits, setMoneyEdits] = useState<Partial<typeof saved.money>>({})
  const money = { ...saved.money, ...moneyEdits }
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState(false)
  const job = rates.find((rate) => rate.id === period.jobId)
  const jobSnapshot = job ? snapshotFromRate(job) : null
  const hours = reconcileHours(estimated, { ...saved.hours, ...hourEdits })
  const { rows: amounts, actuals } = reconcileMoney(period, estimate, money)
  const invalidHours = hours.rows.some(row => row.invalid)
  const invalidMoney = amounts.some(row => row.invalid)
  const formatHours = (minutes: number) => t('payslip.sheet.hourValue', {
    hours: (minutes / 60).toLocaleString(locale, { maximumFractionDigits: 2 }),
  })
  const formatMoney = (cents: number) =>
    `$${(cents / 100).toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const comments = amounts.flatMap(({ kind, diff }) =>
    diff === null ? [] : [t(`payslip.sheet.${diff === 0 ? 'matches' : diff > 0 ? 'higher' : 'lower'}`, {
      item: t(`payslip.sheet.short.${kind}`), amount: formatMoney(Math.abs(diff)),
    })],
  )

  async function save() {
    setSaveError(false)
    setSaving(true)
    try {
      await onSave({
        ...(moneyEdits.gross !== undefined && { actualGrossCents: actuals.actualGrossCents }),
        ...(moneyEdits.payg !== undefined && { actualPaygCents: actuals.actualPaygCents }),
        ...(moneyEdits.net !== undefined && { actualCents: actuals.actualCents }),
        ...(Object.keys(hourEdits).length > 0 && { actualMinutes: hours.actualMinutes }),
      })
    } catch {
      setSaveError(true)
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-label={t('payslip.sheet.title')}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[90vh] overflow-y-auto rounded-t-2xl border border-[#27272A] bg-[#18181B] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl md:inset-auto md:top-1/2 md:left-1/2 md:w-[32rem] md:max-w-[calc(100vw-2rem)] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: jobColor }}>
              {job?.name ?? period.jobId}
            </p>
            <h2 className="mt-1 text-lg font-semibold text-[#F4F4F5]">{t('payslip.sheet.title')}</h2>
            <p className="mt-1 text-sm text-[#A1A1AA]">
              {period.start} → {period.end}
            </p>
            <p className="text-sm text-[#A1A1AA]">
              {t('payslip.sheet.payday', { date: period.paymentDate })}
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-sm text-[#71717A]">
            {t('calendar.close')}
          </button>
        </div>

        <p className="mt-4 text-sm font-semibold text-[#A1A1AA]">{t('payslip.sheet.hoursTitle')}</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[20rem] text-left text-sm">
            <ComparisonHeader label={t('payslip.sheet.colKind')} />
            <tbody>
              {hours.rows.map(({ kind, ...row }) => (
                <ComparisonRow
                  key={kind}
                  {...row}
                  label={summaryKindLabel(kind, t, jobSnapshot, job?.pay.bands)}
                  format={formatHours}
                  onChange={(value) => setHourEdits((prev) => ({ ...prev, [kind]: value }))}
                />
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#3F3F46] text-[#F4F4F5]">
                <td className="pt-3 font-medium">{t('payslip.sheet.totalHours')}</td>
                <td className="pt-3 text-right tabular-nums">{formatHours(hours.totalEstimated)}</td>
                <td className="pt-3 text-right tabular-nums">
                  {hours.totalActual === null ? '—' : formatHours(hours.totalActual)}
                </td>
                <td className="pt-3 text-right tabular-nums">
                  {difference(hours.totalDiff, formatHours)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {hours.hidden.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {hours.hidden.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setHourEdits(prev => ({ ...prev, [kind]: '' }))}
                className="rounded-full border border-[#27272A] px-2.5 py-1 text-xs text-[#A1A1AA] hover:border-[#C8E664] hover:text-[#C8E664]"
              >
                + {summaryKindLabel(kind, t, jobSnapshot, job?.pay.bands)}
              </button>
            ))}
          </div>
        ) : null}

        {invalidHours && <p role="alert">{t('payslip.sheet.invalidHours')}</p>}

        <p className="mt-5 text-sm font-semibold text-[#A1A1AA]">{t('payslip.sheet.moneyTitle')}</p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[20rem] text-left text-sm">
            <ComparisonHeader label={t('payslip.sheet.colAmount')} />
            <tbody>
              {amounts.map(({ kind, ...row }) => (
                <ComparisonRow key={kind} {...row} label={t(`payslip.sheet.amount.${kind}`)} format={formatMoney}
                  text={money[kind]}
                  onChange={value => setMoneyEdits(prev => ({ ...prev, [kind]: value }))} />
              ))}
            </tbody>
          </table>
        </div>
        {invalidMoney && <p role="alert">{t('payslip.sheet.invalidMoney')}</p>}
        {comments.length > 0 && <p className="mt-2 text-sm text-[#A1A1AA]">{comments.join('; ')}.</p>}
        {saveError && <p role="alert">{t('payslip.sheet.saveError')}</p>}
        <button
          type="button"
          disabled={saving || invalidHours || invalidMoney}
          onClick={() => void save()}
          className="mt-4 min-h-11 w-full rounded-lg bg-[#C8E664] text-sm font-semibold text-black disabled:opacity-50"
        >
          {t('payslip.sheet.save')}
        </button>
      </div>
    </>
  )
}