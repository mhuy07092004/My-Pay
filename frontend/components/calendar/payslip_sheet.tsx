import type { HourKind, PeriodResult } from '@my-pay/engine'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PayslipInput } from '../../src/lib/api'
import { SUMMARY_KINDS, hoursByRate } from '../../src/lib/pay'
import type { RateLookup } from '../../src/lib/pay'
import type { SavedRate } from '../../src/lib/rates'
import {
  formatHours,
  formatMoney,
  parseIsoDate,
  type Period,
} from '../../src/lib/timesheet'
import { estimateShifts } from '../../src/lib/pay'
import type { TaxContext } from '../../src/lib/pay'
import type { PublicHoliday } from '@my-pay/engine'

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

function minutesToHoursInput(minutes: number): string {
  if (minutes <= 0) return ''
  return String(Math.round((minutes / 60) * 100) / 100)
}

function parseHoursInput(value: string): number {
  if (value.trim() === '') return 0
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  return Math.round(n * 60)
}

function estimatedByKindFor(period: Period, estimate: PeriodResult) {
  const rows = hoursByRate(period.shifts, estimate)
  const merged: Partial<Record<HourKind, number>> = {}
  for (const row of rows) {
    for (const kind of SUMMARY_KINDS) {
      const m = row.byKind[kind] ?? 0
      if (m > 0) merged[kind] = (merged[kind] ?? 0) + m
    }
  }
  return merged
}

function initialHourState(
  period: Period,
  estimatedByKind: Partial<Record<HourKind, number>>,
) {
  const hourInputs: Partial<Record<HourKind, string>> = {}
  const extraKinds: HourKind[] = []
  for (const kind of SUMMARY_KINDS) {
    const mins = period.actualMinutes?.[kind]
    if (mins !== undefined && mins > 0) {
      hourInputs[kind] = minutesToHoursInput(mins)
      if ((estimatedByKind[kind] ?? 0) === 0) extraKinds.push(kind)
    }
  }
  return { hourInputs, extraKinds }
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
  const { t } = useTranslation()
  const estimatedByKind = useMemo(
    () => estimatedByKindFor(period, estimate),
    [period, estimate],
  )
  const initial = useMemo(() => initialHourState(period, estimatedByKind), [period, estimatedByKind])
  const [actualNet, setActualNet] = useState(() =>
    period.actual === undefined ? '' : String(period.actual),
  )
  const [hourInputs, setHourInputs] = useState(initial.hourInputs)
  const [extraKinds, setExtraKinds] = useState(initial.extraKinds)
  const [saving, setSaving] = useState(false)

  const job = rates.find((rate) => rate.id === period.jobId)

  const net = period.totals?.net ?? estimate.netCents / 100
  const visibleKinds = SUMMARY_KINDS.filter(
    (kind) =>
      (estimatedByKind[kind] ?? 0) > 0 ||
      extraKinds.includes(kind) ||
      (hourInputs[kind] ?? '') !== '',
  )

  const hiddenKinds = SUMMARY_KINDS.filter((kind) => !visibleKinds.includes(kind))

  let estimatedTotalMinutes = 0
  let payslipTotalMinutes = 0
  for (const kind of SUMMARY_KINDS) {
    estimatedTotalMinutes += estimatedByKind[kind] ?? 0
    payslipTotalMinutes += parseHoursInput(hourInputs[kind] ?? '')
  }

  const enteredNet = actualNet.trim() === '' ? undefined : Number(actualNet)
  const netVariance =
    enteredNet === undefined || Number.isNaN(enteredNet) ? undefined : enteredNet - net

  async function save() {
    setSaving(true)
    try {
      const actualMinutes: Record<string, number> = {}
      for (const kind of SUMMARY_KINDS) {
        const mins = parseHoursInput(hourInputs[kind] ?? '')
        if (mins > 0) actualMinutes[kind] = mins
      }
      await onSave({
        actual: actualNet.trim() === '' ? undefined : Number(actualNet),
        actualMinutes: Object.keys(actualMinutes).length > 0 ? actualMinutes : null,
      })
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
            <thead>
              <tr className="text-xs text-[#71717A]">
                <th className="pb-2 font-medium">{t('payslip.sheet.colKind')}</th>
                <th className="pb-2 text-right font-medium">{t('payslip.sheet.colEstimated')}</th>
                <th className="pb-2 text-right font-medium">{t('payslip.sheet.colPayslip')}</th>
                <th className="pb-2 text-right font-medium">{t('payslip.sheet.colDiff')}</th>
              </tr>
            </thead>
            <tbody>
              {visibleKinds.map((kind) => {
                const est = estimatedByKind[kind] ?? 0
                const slip = parseHoursInput(hourInputs[kind] ?? '')
                const diff = slip - est
                const diffSign = diff > 0 ? '+' : diff < 0 ? '−' : ''
                return (
                  <tr key={kind} className="border-t border-[#27272A]">
                    <td className="py-2 pr-2 text-[#F4F4F5]">{t(`timesheet.summaryKind.${kind}`)}</td>
                    <td className="py-2 text-right tabular-nums text-[#A1A1AA]">
                      {est > 0 ? formatHours(est) : '—'}
                    </td>
                    <td className="py-2 text-right">
                      <input
                        inputMode="decimal"
                        step="0.25"
                        value={hourInputs[kind] ?? ''}
                        onChange={(e) =>
                          setHourInputs((prev) => ({
                            ...prev,
                            [kind]: e.target.value.replace(/[^\d.]/g, ''),
                          }))
                        }
                        className="w-20 rounded-lg border border-[#27272A] bg-[#09090B] px-2 py-1.5 text-right text-[#F4F4F5]"
                        aria-label={t(`timesheet.summaryKind.${kind}`)}
                      />
                    </td>
                    <td className="py-2 text-right tabular-nums text-[#A1A1AA]">
                      {slip > 0 || est > 0
                        ? `${diffSign}${formatHours(Math.abs(diff))}`
                        : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-[#3F3F46] text-[#F4F4F5]">
                <td className="pt-3 font-medium">{t('payslip.sheet.totalHours')}</td>
                <td className="pt-3 text-right tabular-nums">{formatHours(estimatedTotalMinutes)}</td>
                <td className="pt-3 text-right tabular-nums">{formatHours(payslipTotalMinutes)}</td>
                <td className="pt-3 text-right tabular-nums">
                  {formatHours(payslipTotalMinutes - estimatedTotalMinutes)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {hiddenKinds.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-2">
            {hiddenKinds.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setExtraKinds((prev) => [...prev, kind])}
                className="rounded-full border border-[#27272A] px-2.5 py-1 text-xs text-[#A1A1AA] hover:border-[#C8E664] hover:text-[#C8E664]"
              >
                + {t(`timesheet.summaryKind.${kind}`)}
              </button>
            ))}
          </div>
        ) : null}

        <label className="mt-5 block text-sm text-[#A1A1AA]">
          {t('payslip.sheet.actualNet')}
          <span className="ml-2 text-xs text-[#71717A]">
            ({t('timesheet.estimate.afterTax')}: ${formatMoney(net)})
          </span>
          <input
            inputMode="decimal"
            value={actualNet}
            placeholder={period.actual === undefined ? '' : String(period.actual)}
            onChange={(e) => setActualNet(e.target.value.replace(/[^\d.]/g, ''))}
            className="mt-1 w-full rounded-lg border border-[#27272A] bg-[#09090B] px-3 py-2.5 text-[#F4F4F5]"
          />
        </label>
        {netVariance !== undefined ? (
          <p className="mt-2 text-sm text-[#A1A1AA]">
            {t('payslip.sheet.netVariance', { amount: formatMoney(netVariance) })}
          </p>
        ) : null}
        <button
          type="button"
          disabled={saving}
          onClick={() => void save()}
          className="mt-4 min-h-11 w-full rounded-lg bg-[#C8E664] text-sm font-semibold text-black disabled:opacity-50"
        >
          {t('payslip.sheet.save')}
        </button>
      </div>
    </>
  )
}