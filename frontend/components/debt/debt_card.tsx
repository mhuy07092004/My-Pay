import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { Debt } from '../../src/lib/api'
import {
  activeInstallmentIndices,
  completedInstallmentCount,
  dueDateForInstallment,
  installmentCents,
  isDebtComplete,
  type DebtRecord,
} from '../../src/lib/debt'
import { toCents } from '../../src/lib/rates'
import { formatMoney } from '../../src/lib/timesheet'
import { SectionBadge } from './section_badge'

type DebtCardProps = {
  debt: Debt
  todayIso: string
  onEdit: () => void
  onDelete: () => Promise<void>
}

function toRecord(debt: Debt): DebtRecord {
  return {
    id: debt.id,
    name: debt.name,
    kind: debt.kind,
    totalCents: debt.total == null ? null : toCents(debt.total),
    installments: debt.installments,
    remaining: debt.remaining,
    amountCents:
      debt.amount != null
        ? toCents(debt.amount)
        : debt.total != null && debt.installments
          ? Math.floor(toCents(debt.total) / debt.installments)
          : 0,
    cadence: debt.cadence,
    interval: debt.interval,
    nextDueDate: debt.nextDueDate,
    sectionName: debt.section?.name ?? null,
    sectionColor: debt.section?.color ?? null,
    paidInstallments: debt.paidInstallments,
  }
}

export function DebtCard({ debt, todayIso, onEdit, onDelete }: DebtCardProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const [confirm, setConfirm] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState(false)

  const record = toRecord(debt)
  const done = completedInstallmentCount(record, todayIso)
  const complete = isDebtComplete(record, todayIso)
  const active = activeInstallmentIndices(record, todayIso)
  const nextDueDate = active.length > 0 ? dueDateForInstallment(record, active[0]) : null
  const isInstallment = debt.kind === 'installment' && debt.installments != null
  const progressPct =
    isInstallment && debt.installments! > 0 ? Math.min(100, (done / debt.installments!) * 100) : 0

  const leftCents = isInstallment
    ? active.reduce((sum, k) => {
        const inst = (debt.installments ?? 0) - (debt.remaining ?? 0) + k + 1
        return sum + installmentCents(record, inst)
      }, 0)
    : record.amountCents

  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })

  async function remove() {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setDeleting(true)
    setDeleteError(false)
    try {
      await onDelete()
    } catch {
      setDeleteError(true)
      setConfirm(false)
    } finally {
      setDeleting(false)
    }
  }

  return (
    <article
      className={`rounded-xl border border-[#27272A] bg-[#18181B] p-4 ${complete ? 'opacity-70' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-[#F4F4F5]">{debt.name}</h3>
            {debt.section ? <SectionBadge name={debt.section.name} color={debt.section.color} /> : null}
          </div>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            ${formatMoney(leftCents / 100)}
            {debt.kind === 'ongoing' ? ` · ${t('debt.ongoingLabel')}` : ` · ${t(`debt.interval.${debt.interval}`)}`}
          </p>
          {complete ? (
            <p className="mt-1 text-xs text-[#71717A]">{t('debt.completed')}</p>
          ) : nextDueDate ? (
            <p className="mt-1 text-xs text-[#71717A]">
              {t('debt.nextDue', { date: dateFmt.format(new Date(nextDueDate + 'T12:00:00')) })}
            </p>
          ) : null}
        </div>
        {isInstallment ? (
          <span className="shrink-0 text-xs font-medium text-[#71717A]">
            {t('debt.progress', { done, total: debt.installments })}
          </span>
        ) : null}
      </div>
      {isInstallment ? (
        <div
          className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#27272A]"
          role="progressbar"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={debt.installments ?? 0}
        >
          <div
            className="h-full rounded-full bg-[#C8E664] transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onEdit}
          className="min-h-10 rounded-lg border border-[#27272A] px-3 text-sm font-medium text-[#E4E4E7] hover:bg-[#27272A]"
        >
          {t('debt.edit')}
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => void remove()}
          className={`min-h-10 rounded-lg border px-3 text-sm font-medium disabled:opacity-50 ${
            confirm
              ? 'border-[#7F1D1D] bg-[#7F1D1D]/30 text-[#EF4444]'
              : 'border-[#27272A] text-[#EF4444] hover:bg-[#27272A]'
          }`}
        >
          {confirm ? t('debt.deleteConfirm') : t('debt.delete')}
        </button>
      </div>
      {deleteError ? <p className="mt-2 text-sm text-[#EF4444]">{t('debt.deleteError')}</p> : null}
    </article>
  )
}
