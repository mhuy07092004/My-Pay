import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { Debt } from '../../src/lib/api'
import {
  activeInstallmentIndices,
  completedInstallmentCount,
  dueDateForInstallment,
  isDebtComplete,
  type DebtRecord,
} from '../../src/lib/debt'
import { toCents } from '../../src/lib/rates'
import { formatMoney } from '../../src/lib/timesheet'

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
    totalCents: toCents(debt.total),
    installments: debt.installments,
    remaining: debt.remaining,
    interval: debt.interval,
    nextDueDate: debt.nextDueDate,
  }
}

export function DebtCard({ debt, todayIso, onEdit, onDelete }: DebtCardProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const record = toRecord(debt)
  const done = completedInstallmentCount(record, todayIso)
  const complete = isDebtComplete(record, todayIso)
  const active = activeInstallmentIndices(record, todayIso)
  const nextDueDate = active.length > 0 ? dueDateForInstallment(record, active[0]) : null

  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })

  async function handleDelete() {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setDeleting(true)
    try {
      await onDelete()
    } finally {
      setDeleting(false)
      setConfirmDelete(false)
    }
  }

  return (
    <article
      className={`rounded-xl border border-[#27272A] bg-[#18181B] p-4 ${complete ? 'opacity-60' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold text-[#F4F4F5]">{debt.name}</h3>
          <p className="mt-1 text-sm text-[#A1A1AA]">
            ${formatMoney(debt.total)} · {t(`debt.interval.${debt.interval}`)} ·{' '}
            {t('debt.progress', { done, total: debt.installments })}
          </p>
          {complete ? (
            <p className="mt-1 text-xs text-[#71717A]">{t('debt.completed')}</p>
          ) : nextDueDate ? (
            <p className="mt-1 text-xs text-[#71717A]">
              {t('debt.nextDue', { date: dateFmt.format(new Date(nextDueDate + 'T12:00:00')) })}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            onClick={onEdit}
            className="min-h-9 rounded-lg px-2 text-xs font-medium text-[#C8E664] hover:bg-[#2A3018]"
          >
            {t('debt.edit')}
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={() => void handleDelete()}
            className="min-h-9 rounded-lg px-2 text-xs font-medium text-[#EF4444] hover:bg-[#7F1D1D]/30 disabled:opacity-50"
          >
            {confirmDelete ? t('debt.deleteConfirm') : t('debt.delete')}
          </button>
        </div>
      </div>
    </article>
  )
}