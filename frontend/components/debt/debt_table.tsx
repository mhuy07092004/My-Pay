import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { DebtOccurrence, DebtTableResult } from '../../src/lib/debt'
import { formatMoney } from '../../src/lib/timesheet'

type DebtTableProps = {
  table: DebtTableResult
  onRequestMarkPaid: (occurrence: DebtOccurrence, paid: boolean) => void
}

function money(cents: number): string {
  return formatMoney(cents / 100)
}

function rowKey(occurrence: DebtOccurrence): string {
  return `${occurrence.debtId}:${occurrence.installment}`
}

type DebtRowProps = {
  occurrence: DebtOccurrence
  paid: boolean
  expanded: boolean
  onToggle: () => void
  onRequestMarkPaid: (paid: boolean) => void
  dateFmt: Intl.DateTimeFormat
  t: (key: string, opts?: Record<string, unknown>) => string
}

function DebtRow({ occurrence, paid, expanded, onToggle, onRequestMarkPaid, dateFmt, t }: DebtRowProps) {
  const dateLabel = dateFmt.format(new Date(occurrence.dueDate + 'T12:00:00'))
  const instLabel = t('debt.installmentLine', {
    current: occurrence.installment,
    total: occurrence.installments,
  })

  return (
    <>
      <tr
        className={`cursor-pointer border-b border-[#27272A] ${paid ? 'bg-[#121212]/80 hover:bg-[#1A1A1A]' : 'hover:bg-[#1E1E1E]'}`}
        onClick={onToggle}
      >
        <td className="px-4 py-3">
          <div className="flex items-start gap-2">
            {occurrence.sectionColor ? (
              <span
                aria-hidden
                className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: occurrence.sectionColor }}
              />
            ) : null}
            <div className={`min-w-0 flex-1 ${paid ? 'opacity-50' : ''}`}>
              <p className={`font-semibold text-[#F4F4F5] ${paid ? 'line-through' : ''}`}>{occurrence.name}</p>
              <p className="mt-0.5 text-xs text-[#71717A]">
                {instLabel} · {dateLabel}
              </p>
            </div>
          </div>
        </td>
        <td className="px-4 py-3 text-right">
          <div className={`flex items-center justify-end gap-2 ${paid ? 'opacity-50' : ''}`}>
            <span className={`text-base font-semibold text-[#F4F4F5] ${paid ? 'line-through' : ''}`}>
              −${money(occurrence.amountCents)}
            </span>
            {paid ? (
              <span className="rounded-full bg-[#27272A] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#71717A]">
                {t('debt.paidChip')}
              </span>
            ) : (
              <span
                aria-hidden
                className={`text-[#52525B] transition-transform ${expanded ? 'rotate-180' : ''}`}
              >
                ▾
              </span>
            )}
          </div>
        </td>
      </tr>
      {expanded && !paid ? (
        <tr className="border-b border-[#27272A] bg-[#09090B]">
          <td colSpan={2} className="px-4 py-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRequestMarkPaid(true)
              }}
              className="min-h-10 rounded-lg border border-[#27272A] px-4 text-sm font-medium text-[#C8E664] hover:bg-[#2A3018]"
            >
              {t('debt.alreadyPaid')}
            </button>
          </td>
        </tr>
      ) : null}
      {paid && expanded ? (
        <tr className="border-b border-[#27272A] bg-[#09090B]">
          <td colSpan={2} className="px-4 py-3">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onRequestMarkPaid(false)
              }}
              className="min-h-10 rounded-lg border border-[#27272A] px-4 text-sm text-[#A1A1AA] hover:text-[#F4F4F5]"
            >
              {t('debt.undoPaid')}
            </button>
          </td>
        </tr>
      ) : null}
    </>
  )
}

export function DebtTable({ table, onRequestMarkPaid }: DebtTableProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const paidRows = table.paidInWindow

  return (
    <section className="overflow-hidden rounded-xl border border-[#27272A] bg-[#18181B]">
      <table className="w-full text-sm">
        <tbody>
          {table.rows.map((row) => {
            if (row.kind === 'upcoming') {
              return (
                <tr key="upcoming" className="border-b border-[#27272A] bg-[#121212]">
                  <td className="px-4 py-3 font-medium text-[#F4F4F5]">
                    {t('debt.upcomingPay')}
                    <p className="mt-0.5 text-xs font-normal text-[#71717A]">
                      {dateFmt.format(new Date(row.paymentDate + 'T12:00:00'))} · {row.jobName}
                    </p>
                    <p className="mt-1 text-[10px] font-normal text-[#52525B]">{t('debt.estimateNote')}</p>
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-[#C8E664]">${money(row.netCents)}</td>
                </tr>
              )
            }
            if (row.kind === 'debt') {
              const { occurrence } = row
              const key = rowKey(occurrence)
              return (
                <DebtRow
                  key={key}
                  occurrence={occurrence}
                  paid={false}
                  expanded={expandedKey === key}
                  onToggle={() => setExpandedKey((prev) => (prev === key ? null : key))}
                  onRequestMarkPaid={(paid) => onRequestMarkPaid(occurrence, paid)}
                  dateFmt={dateFmt}
                  t={t}
                />
              )
            }
            const negative = row.amountCents < 0
            return (
              <tr key="remaining" className="bg-[#121212]">
                <td className="px-4 py-3 font-semibold text-[#F4F4F5]">{t('debt.remainingAfter')}</td>
                <td
                  className={`px-4 py-3 text-right text-lg font-bold ${
                    negative ? 'text-[#EF4444]' : 'text-[#C8E664]'
                  }`}
                >
                  ${money(row.amountCents)}
                </td>
              </tr>
            )
          })}
          {paidRows.map((occurrence) => {
            const key = `paid:${rowKey(occurrence)}`
            return (
              <DebtRow
                key={key}
                occurrence={occurrence}
                paid
                expanded={expandedKey === key}
                onToggle={() => setExpandedKey((prev) => (prev === key ? null : key))}
                onRequestMarkPaid={(nextPaid) => onRequestMarkPaid(occurrence, nextPaid)}
                dateFmt={dateFmt}
                t={t}
              />
            )
          })}
        </tbody>
      </table>
    </section>
  )
}