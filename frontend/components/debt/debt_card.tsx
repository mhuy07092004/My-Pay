import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { Debt } from '../../src/lib/api'
import {
  activeInstallmentIndices,
  completedInstallmentCount,
  debtSummary,
  dueDateForInstallment,
  installmentNumberFromRemaining,
  isDebtComplete,
  type DebtRecord,
} from '../../src/lib/debt'
import { toCents } from '../../src/lib/rates'
import { formatMoney } from '../../src/lib/timesheet'
import { SectionBadge } from './section_badge'

type DebtCardProps = {
  debt: Debt
  todayIso: string
  onOpen: () => void
}

function toRecord(debt: Debt): DebtRecord {
  return {
    id: debt.id,
    name: debt.name,
    totalCents: toCents(debt.total),
    installments: debt.installments,
    remaining: debt.remaining,
    interval: debt.interval,
    nextDueDate: debt.nextDueDate,
    sectionName: debt.section?.name ?? null,
    sectionColor: debt.section?.color ?? null,
  }
}

export function DebtCard({ debt, todayIso, onOpen }: DebtCardProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'

  const record = toRecord(debt)
  const done = completedInstallmentCount(record, todayIso)
  const complete = isDebtComplete(record, todayIso)
  const active = activeInstallmentIndices(record, todayIso)
  const nextDueDate = active.length > 0 ? dueDateForInstallment(record, active[0]) : null
  const progressPct = debt.installments > 0 ? Math.min(100, (done / debt.installments) * 100) : 0

  const summary = debtSummary({
    totalCents: record.totalCents,
    installments: debt.installments,
    currentInstallment: installmentNumberFromRemaining(debt.installments, debt.remaining),
    interval: debt.interval,
    nextDueDate: debt.nextDueDate,
  })

  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })

  return (
    <article>
      <button
        type="button"
        onClick={onOpen}
        className={`w-full rounded-xl border border-[#27272A] bg-[#18181B] p-4 text-left transition-colors hover:border-[#3F3F46] ${
          complete ? 'opacity-60' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-semibold text-[#F4F4F5]">{debt.name}</h3>
              {debt.section ? <SectionBadge name={debt.section.name} color={debt.section.color} /> : null}
            </div>
            <p className="mt-1 text-sm text-[#A1A1AA]">
              ${formatMoney(summary.totalLeftCents / 100)} · {t(`debt.interval.${debt.interval}`)}
            </p>
            {complete ? (
              <p className="mt-1 text-xs text-[#71717A]">{t('debt.completed')}</p>
            ) : nextDueDate ? (
              <p className="mt-1 text-xs text-[#71717A]">
                {t('debt.nextDue', { date: dateFmt.format(new Date(nextDueDate + 'T12:00:00')) })}
              </p>
            ) : null}
          </div>
          <span className="shrink-0 text-xs font-medium text-[#71717A]">
            {t('debt.progress', { done, total: debt.installments })}
          </span>
        </div>
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#27272A]"
          role="progressbar"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={debt.installments}
        >
          <div
            className="h-full rounded-full bg-[#C8E664] transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </button>
    </article>
  )
}