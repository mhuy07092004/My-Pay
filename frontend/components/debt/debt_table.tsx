import { useState } from 'react'
import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import { HTML_LANG, isAppLanguage } from '../../src/i18n/config'
import type { Debt } from '../../src/lib/api'
import type { SavingPlan, SavingTier, SavingTierMode } from '../../src/lib/api'
import type { DebtDetail, DebtOccurrence, DebtTableResult } from '../../src/lib/debt'
import { VIRTUAL_RENT_ID } from '../../src/lib/debt'
import { formatMoney } from '../../src/lib/timesheet'
import { Button } from '../button/button'
import { DebtProgress } from './debt_progress'
import { SavingPanel } from '../calculator/saving_panel'
import { SectionBadge } from './section_badge'

type DebtTableProps = {
  table: DebtTableResult
  otherExpanded: boolean
  onToggleOther: () => void
  onRequestMarkPaid: (occurrence: DebtOccurrence, paid: boolean) => void
  onEditDebt: (debt: Debt) => void
  onDeleteDebt: (debt: Debt) => Promise<void>
  debtById: Map<string, Debt>
  disposableCents: number
  tiers: SavingTier[]
  plan: SavingPlan | null
  savingCents: number
  onSelectTier: (mode: SavingTierMode, customCents?: number) => void
  leftToSpendCents: number
}

function money(cents: number): string {
  return formatMoney(cents / 100)
}

function rowKey(occurrence: DebtOccurrence): string {
  return `${occurrence.debtId}:${occurrence.installment}`
}

function cadenceLabel(
  t: TFunction,
  every: number,
  unit: string,
): string {
  if (every === 1 && unit === 'week') return t('debt.interval.weekly')
  if (every === 2 && unit === 'week') return t('debt.interval.fortnightly')
  if (every === 1 && unit === 'month') return t('debt.interval.monthly')
  const unitKey =
    unit === 'day'
      ? 'debt.unit.day'
      : unit === 'week'
        ? 'debt.unit.week'
        : unit === 'month'
          ? 'debt.unit.month'
          : 'debt.unit.year'
  return t('debt.cadenceCustom', { every, unit: t(unitKey) })
}

function DeleteDebtButton({
  onDelete,
  t,
}: {
  onDelete: () => Promise<void>
  t: TFunction
}) {
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  async function remove() {
    if (!confirm) {
      setConfirm(true)
      return
    }
    setBusy(true)
    setFailed(false)
    try {
      await onDelete()
    } catch {
      setFailed(true)
      setConfirm(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation()
          void remove()
        }}
        className={`min-h-10 rounded-lg border px-4 text-sm font-medium disabled:opacity-50 ${
          confirm
            ? 'border-[#7F1D1D] bg-[#7F1D1D]/30 text-[#EF4444]'
            : 'border-[#27272A] text-[#EF4444] hover:bg-[#27272A]'
        }`}
      >
        {confirm ? t('debt.deleteConfirm') : t('debt.delete')}
      </button>
      {failed ? <p className="text-xs text-[#EF4444]">{t('debt.deleteError')}</p> : null}
    </div>
  )
}

type DebtRowProps = {
  occurrence: DebtOccurrence
  detail: DebtDetail
  paid: boolean
  expanded: boolean
  onToggle: () => void
  onRequestMarkPaid: (paid: boolean) => void
  onEdit: () => void
  onDelete?: () => Promise<void>
  dateFmt: Intl.DateTimeFormat
  t: TFunction
}

function DebtRow({
  occurrence,
  detail,
  paid,
  expanded,
  onToggle,
  onRequestMarkPaid,
  onEdit,
  onDelete,
  dateFmt,
  t,
}: DebtRowProps) {
  const dateLabel = dateFmt.format(new Date(occurrence.dueDate + 'T12:00:00'))
  const instLabel =
    occurrence.installments != null
      ? t('debt.installmentLine', { current: occurrence.installment, total: occurrence.installments })
      : occurrence.kind === 'rent'
        ? t('debt.rentLabel')
        : t('debt.ongoingLabel')

  const { record } = detail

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
      {expanded ? (
        <tr className="border-b border-[#27272A] bg-[#09090B]">
          <td colSpan={2} className="px-4 py-3">
            <DetailPanel record={record} detail={detail} dateFmt={dateFmt} t={t} />
            <div className="mt-3 flex flex-wrap gap-2">
              {!paid && occurrence.amountCents > 0 ? (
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
              ) : null}
              {paid ? (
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
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={(e) => {
                  e.stopPropagation()
                  onEdit()
                }}
              >
                {t('debt.edit')}
              </Button>
              {onDelete ? <DeleteDebtButton onDelete={onDelete} t={t} /> : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

function DetailPanel({
  record,
  detail,
  dateFmt,
  t,
}: {
  record: DebtDetail['record']
  detail: DebtDetail
  dateFmt: Intl.DateTimeFormat
  t: TFunction
}) {
  const cadence = cadenceLabel(t, record.cadence.every, record.cadence.unit)
  return (
    <div className="space-y-2 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        {record.sectionName && record.sectionColor ? (
          <SectionBadge name={record.sectionName} color={record.sectionColor} />
        ) : null}
        {detail.complete ? (
          <span className="text-xs text-[#71717A]">{t('debt.completed')}</span>
        ) : null}
      </div>
      <p className="text-[#A1A1AA]">
        ${money(detail.leftCents)} · {cadence}
      </p>
      {detail.nextDueDate ? (
        <p className="text-xs text-[#71717A]">
          {t('debt.nextDue', { date: dateFmt.format(new Date(detail.nextDueDate + 'T12:00:00')) })}
        </p>
      ) : null}
      <DebtProgress done={detail.done} total={detail.totalInstallments} complete={detail.complete} />
      {detail.totalInstallments != null ? (
        <p className="text-xs text-[#71717A]">
          {t('debt.progress', { done: detail.done, total: detail.totalInstallments })}
        </p>
      ) : null}
    </div>
  )
}

function OtherDebtRow({
  detail,
  expanded,
  onToggle,
  onEdit,
  onDelete,
  dateFmt,
  t,
}: {
  detail: DebtDetail
  expanded: boolean
  onToggle: () => void
  onEdit: () => void
  onDelete?: () => Promise<void>
  dateFmt: Intl.DateTimeFormat
  t: TFunction
}) {
  return (
    <>
      <tr className="cursor-pointer border-b border-[#27272A] hover:bg-[#1E1E1E]" onClick={onToggle}>
        <td className="px-4 py-3 text-[#A1A1AA]">
          <p className="font-medium text-[#E4E4E7]">{detail.record.name}</p>
          {detail.nextDueDate ? (
            <p className="mt-0.5 text-xs text-[#71717A]">
              {t('debt.nextDue', { date: dateFmt.format(new Date(detail.nextDueDate + 'T12:00:00')) })}
            </p>
          ) : (
            <p className="mt-0.5 text-xs text-[#71717A]">{t('debt.completed')}</p>
          )}
        </td>
        <td className="px-4 py-3 text-right text-[#71717A]">${money(detail.leftCents)}</td>
      </tr>
      {expanded ? (
        <tr className="border-b border-[#27272A] bg-[#09090B]">
          <td colSpan={2} className="px-4 py-3">
            <DetailPanel record={detail.record} detail={detail} dateFmt={dateFmt} t={t} />
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => onEdit()}>
                {t('debt.edit')}
              </Button>
              {onDelete ? <DeleteDebtButton onDelete={onDelete} t={t} /> : null}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  )
}

export function DebtTable({
  table,
  otherExpanded,
  onToggleOther,
  onRequestMarkPaid,
  onEditDebt,
  onDeleteDebt,
  debtById,
  disposableCents,
  tiers,
  plan,
  savingCents,
  onSelectTier,
  leftToSpendCents,
}: DebtTableProps) {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const dateFmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const paidRows = table.paidInWindow
  const otherToggle = table.rows.find((r) => r.kind === 'other_toggle')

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
              const { occurrence, detail } = row
              const key = rowKey(occurrence)
              const debt =
                occurrence.debtId === VIRTUAL_RENT_ID
                  ? null
                  : debtById.get(occurrence.debtId)
              return (
                <DebtRow
                  key={key}
                  occurrence={occurrence}
                  detail={detail}
                  paid={false}
                  expanded={expandedKey === key}
                  onToggle={() => setExpandedKey((prev) => (prev === key ? null : key))}
                  onRequestMarkPaid={(paid) => onRequestMarkPaid(occurrence, paid)}
                  onDelete={debt && debt.kind !== 'rent' ? () => onDeleteDebt(debt) : undefined}
                  onEdit={() => {
                    if (debt) onEditDebt(debt)
                    else if (occurrence.kind === 'rent') {
                      onEditDebt({
                        id: VIRTUAL_RENT_ID,
                        name: 'Rent',
                        kind: 'rent',
                        total: null,
                        installments: null,
                        remaining: null,
                        amount: detail.record.amountCents / 100,
                        cadence: detail.record.cadence,
                        interval: detail.record.interval,
                        nextDueDate: detail.record.nextDueDate,
                        section: null,
                        paidInstallments: detail.record.paidInstallments ?? [],
                        createdAt: '',
                      })
                    }
                  }}
                  dateFmt={dateFmt}
                  t={t}
                />
              )
            }
            if (row.kind === 'other_toggle') {
              return (
                <tr
                  key="other_toggle"
                  className="cursor-pointer border-b border-[#27272A] bg-[#141414] hover:bg-[#1A1A1A]"
                  onClick={onToggleOther}
                >
                  <td colSpan={2} className="px-4 py-2.5 text-sm font-medium text-[#A1A1AA]">
                    {t('debt.otherDebts', { count: row.count })}
                    <span className={`ml-2 text-[#52525B] transition-transform ${otherExpanded ? 'rotate-180' : ''}`}>
                      ▾
                    </span>
                  </td>
                </tr>
              )
            }
            if (row.kind === 'after_fixed') {
              const negative = row.amountCents < 0
              return (
                <tr key="after_fixed" className="border-b border-[#27272A] bg-[#121212]">
                  <td className="px-4 py-3 font-semibold text-[#F4F4F5]">{t('debt.afterFixed')}</td>
                  <td
                    className={`px-4 py-3 text-right font-semibold ${negative ? 'text-[#EF4444]' : 'text-[#F4F4F5]'}`}
                  >
                    ${money(row.amountCents)}
                  </td>
                </tr>
              )
            }
            if (row.kind === 'remaining') {
              const negative = leftToSpendCents < 0
              return (
                <tr key="remaining" className="bg-[#121212]">
                  <td className="px-4 py-3 font-semibold text-[#F4F4F5]">{t('debt.leftToSpend')}</td>
                  <td
                    className={`px-4 py-3 text-right text-lg font-bold ${
                      negative ? 'text-[#EF4444]' : 'text-[#C8E664]'
                    }`}
                  >
                    ${money(leftToSpendCents)}
                  </td>
                </tr>
              )
            }
            return null
          })}
          {otherExpanded && otherToggle
            ? table.otherDebtDetails.map((detail) => {
                const key = `other:${detail.record.id}`
                const debt = debtById.get(detail.record.id)
                return (
                  <OtherDebtRow
                    key={key}
                    detail={detail}
                    expanded={expandedKey === key}
                    onToggle={() => setExpandedKey((prev) => (prev === key ? null : key))}
                    onEdit={() => debt && onEditDebt(debt)}
                    onDelete={debt && debt.kind !== 'rent' ? () => onDeleteDebt(debt) : undefined}
                    dateFmt={dateFmt}
                    t={t}
                  />
                )
              })
            : null}
          <tr className="border-t border-[#27272A] bg-[#09090B]">
            <td colSpan={2} className="px-4 py-3">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[#52525B]">{t('debt.savings')}</p>
              <SavingPanel
                disposableCents={disposableCents}
                tiers={tiers}
                selectedMode={plan?.mode ?? null}
                savingCents={savingCents}
                onSelect={onSelectTier}
              />
            </td>
          </tr>
          {paidRows.map((occurrence) => {
            const key = `paid:${rowKey(occurrence)}`
            const detail = debtDetailFromOccurrence(table, occurrence)
            return (
              <DebtRow
                key={key}
                occurrence={occurrence}
                detail={detail}
                paid
                expanded={expandedKey === key}
                onToggle={() => setExpandedKey((prev) => (prev === key ? null : key))}
                onRequestMarkPaid={(nextPaid) => onRequestMarkPaid(occurrence, nextPaid)}
                onEdit={() => {
                  const debt = debtById.get(occurrence.debtId)
                  if (debt) onEditDebt(debt)
                }}
                onDelete={
                  occurrence.kind === 'rent'
                    ? undefined
                    : async () => {
                        const debt = debtById.get(occurrence.debtId)
                        if (debt && debt.kind !== 'rent') await onDeleteDebt(debt)
                      }
                }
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

function debtDetailFromOccurrence(table: DebtTableResult, occurrence: DebtOccurrence): DebtDetail {
  const hit = table.rows.find(
    (r) => r.kind === 'debt' && r.occurrence.debtId === occurrence.debtId,
  )
  if (hit?.kind === 'debt') return hit.detail
  const other = table.otherDebtDetails.find((d) => d.record.id === occurrence.debtId)
  if (other) return other
  return {
    record: {
      id: occurrence.debtId,
      name: occurrence.name,
      kind: occurrence.kind,
      totalCents: null,
      installments: occurrence.installments,
      remaining: null,
      amountCents: occurrence.amountCents,
      cadence: { every: 1, unit: 'week' },
      interval: 'weekly',
      nextDueDate: occurrence.dueDate,
    },
    leftCents: occurrence.amountCents,
    done: 0,
    totalInstallments: occurrence.installments,
    complete: false,
    nextDueDate: occurrence.dueDate,
  }
}