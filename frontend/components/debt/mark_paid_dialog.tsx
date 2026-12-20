import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { DebtOccurrence } from '../../src/lib/debt'
import { formatMoney } from '../../src/lib/timesheet'
import { Button } from '../button/button'
import { Modal } from '../modal/modal'

type MarkPaidDialogProps = {
  open: boolean
  occurrence: DebtOccurrence | null
  undo: boolean
  onClose: () => void
  onConfirm: () => Promise<void>
}

export function MarkPaidDialog({ open, occurrence, undo, onClose, onConfirm }: MarkPaidDialogProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const [saving, setSaving] = useState(false)

  if (!occurrence) return null

  const dateLabel = dateFmt.format(new Date(occurrence.dueDate + 'T12:00:00'))
  const amountLabel = formatMoney(occurrence.amountCents / 100)
  const title = undo ? t('debt.markPaidUndoTitle') : t('debt.markPaidTitle')
  const body = undo
    ? t('debt.markPaidUndoBody', {
        name: occurrence.name,
        current: occurrence.installment,
        total: occurrence.installments,
        amount: amountLabel,
        date: dateLabel,
      })
    : t('debt.markPaidBody', {
        name: occurrence.name,
        current: occurrence.installment,
        total: occurrence.installments,
        amount: amountLabel,
        date: dateLabel,
      })

  async function accept() {
    setSaving(true)
    try {
      await onConfirm()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const footer = (
    <div className="flex items-center justify-between gap-3">
      <button type="button" onClick={onClose} className="min-h-11 px-2 text-sm text-[#A1A1AA]">
        {t('calendar.close')}
      </button>
      <Button disabled={saving} className="min-h-11" onClick={() => void accept()}>
        {undo ? t('debt.markPaidUndoAccept') : t('debt.markPaidAccept')}
      </Button>
    </div>
  )

  return (
    <Modal open={open} ariaLabel={title} onClose={onClose} footer={footer}>
      <h2 className="text-lg font-semibold text-[#F4F4F5]">{title}</h2>
      <p className="mt-3 text-sm text-[#A1A1AA]">{body}</p>
    </Modal>
  )
}