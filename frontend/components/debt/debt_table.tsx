import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { DebtTableResult } from '../../src/lib/debt'
import { formatMoney } from '../../src/lib/timesheet'

type DebtTableProps = {
  table: DebtTableResult
}

function money(cents: number): string {
  return formatMoney(cents / 100)
}

export function DebtTable({ table }: DebtTableProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <section className="overflow-hidden rounded-xl border border-[#27272A] bg-[#18181B]">
      <table className="w-full text-sm">
        <tbody>
          {table.rows.map((row, index) => {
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
              return (
                <tr key={`${occurrence.debtId}-${occurrence.installment}-${index}`} className="border-b border-[#27272A]">
                  <td className="px-4 py-2.5 text-[#E4E4E7]">
                    {occurrence.sectionColor ? (
                      <span
                        aria-hidden
                        className="mr-2 inline-block h-2 w-2 rounded-full align-middle"
                        style={{ backgroundColor: occurrence.sectionColor }}
                      />
                    ) : null}
                    {occurrence.name}
                    <span className="text-[#71717A]">
                      {' '}
                      ·{' '}
                      {t('debt.installmentLine', {
                        current: occurrence.installment,
                        total: occurrence.installments,
                      })}
                      {' '}
                      · {dateFmt.format(new Date(occurrence.dueDate + 'T12:00:00'))}
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right font-medium text-[#F4F4F5]">
                    −${money(occurrence.amountCents)}
                  </td>
                </tr>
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
        </tbody>
      </table>
      {table.overdueBeforePay.length > 0 ? (
        <div className="border-t border-[#27272A] px-4 py-3">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#52525B]">
            {t('debt.dueBeforePayday')}
          </p>
          <ul className="mt-2 space-y-1 text-xs text-[#71717A]">
            {table.overdueBeforePay.map((occurrence) => (
              <li key={`${occurrence.debtId}-${occurrence.installment}`} className="flex justify-between gap-2">
                <span>
                  {occurrence.name} ·{' '}
                  {t('debt.installmentLine', {
                    current: occurrence.installment,
                    total: occurrence.installments,
                  })}{' '}
                  · {dateFmt.format(new Date(occurrence.dueDate + 'T12:00:00'))}
                </span>
                <span>−${money(occurrence.amountCents)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}