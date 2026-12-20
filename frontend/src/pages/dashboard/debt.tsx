import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { DebtCard } from '../../../components/debt/debt_card'
import { DebtForm } from '../../../components/debt/debt_form'
import { DebtTable } from '../../../components/debt/debt_table'
import { MarkPaidDialog } from '../../../components/debt/mark_paid_dialog'
import { Button } from '../../../components/button/button'
import { PageHeader } from '../../../components/layout/page_header'
import { Select } from '../../../components/select/select'
import { LoadError } from '../../../components/skeleton/load_error'
import { LoadingRegion, Skeleton } from '../../../components/skeleton/skeleton'
import { usePayData } from '../../context/PayDataContext'
import { useTimesheet } from '../../context/TimesheetContext'
import type { Debt } from '../../lib/api'
import {
  buildDebtTable,
  type DebtOccurrence,
  type DebtSortMode,
  type SortableDebt,
  sortDebts,
} from '../../lib/debt'
import { useDebts } from '../../lib/queries'
import { toCents } from '../../lib/rates'
import { startOfDay, toIsoDate } from '../../lib/timesheet'

function toRecord(debt: Debt): SortableDebt {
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
    paidInstallments: debt.paidInstallments,
    createdAt: debt.createdAt,
  }
}

export function Debt() {
  const { t } = useTranslation()
  const { rates } = usePayData()
  const { periods } = useTimesheet()
  const { debts, loading, error, retry, add, update, remove, markPaid } = useDebts()
  const todayIso = useMemo(() => toIsoDate(startOfDay(new Date())), [])

  const [sortMode, setSortMode] = useState<DebtSortMode>('newest')
  const [markDialog, setMarkDialog] = useState<{
    occurrence: DebtOccurrence
    undo: boolean
  } | null>(null)

  const activeJobs = useMemo(() => rates.filter((rate) => !rate.archived), [rates])

  const primaryJob = useMemo(
    () => activeJobs.find((job) => job.isPrimary) ?? null,
    [activeJobs],
  )

  const debtRecords = useMemo(() => debts.map(toRecord), [debts])

  const sortedDebts = useMemo(
    () => sortDebts(debtRecords, sortMode, todayIso),
    [debtRecords, sortMode, todayIso],
  )

  const debtById = useMemo(() => new Map(debts.map((debt) => [debt.id, debt])), [debts])

  const sectionSuggestions = useMemo(
    () => debts.map((debt) => debt.section).filter(Boolean),
    [debts],
  )

  const table = useMemo(() => {
    if (!primaryJob) return null
    return buildDebtTable({
      jobId: primaryJob.id,
      schedule: {
        scheduleStart: primaryJob.scheduleStart,
        payDate: primaryJob.payDate,
        payCycle: primaryJob.payCycle,
      },
      jobName: primaryJob.name,
      todayIso,
      periods,
      debts: debtRecords,
    })
  }, [primaryJob, todayIso, periods, debtRecords])

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Debt | null>(null)

  function openAdd() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(debt: Debt) {
    setEditing(debt)
    setFormOpen(true)
  }

  function requestMarkPaid(occurrence: DebtOccurrence, paid: boolean) {
    if (paid) setMarkDialog({ occurrence, undo: false })
    else setMarkDialog({ occurrence, undo: true })
  }

  const sortOptions: { value: DebtSortMode; label: string }[] = [
    { value: 'newest', label: t('debt.sort.newest') },
    { value: 'oldest', label: t('debt.sort.oldest') },
    { value: 'remainingAsc', label: t('debt.sort.remainingAsc') },
    { value: 'remainingDesc', label: t('debt.sort.remainingDesc') },
    { value: 'amountDesc', label: t('debt.sort.amountDesc') },
    { value: 'amountAsc', label: t('debt.sort.amountAsc') },
  ]

  const headerActions = (
    <Button type="button" size="sm" onClick={openAdd}>
      {t('debt.addNew')}
    </Button>
  )

  const missingPrimary = activeJobs.length > 0 && !primaryJob

  return (
    <>
      <PageHeader title={t('debt.title')} description={t('debt.subtitle')} actions={headerActions} />
      {error ? <LoadError onRetry={retry} /> : null}
      {error ? null : (
        <>
          {activeJobs.length === 0 ? (
            <p className="rounded-xl border border-[#27272A] bg-[#18181B] p-4 text-sm text-[#A1A1AA]">
              {t('debt.noJobs')}{' '}
              <Link to="/dashboard/settings" className="font-medium text-[#C8E664] hover:underline">
                {t('debt.goSettings')}
              </Link>
            </p>
          ) : missingPrimary ? (
            <p className="rounded-xl border border-[#27272A] bg-[#18181B] p-4 text-sm text-[#A1A1AA]">
              {t('debt.noPrimaryJob')}{' '}
              <Link to="/dashboard/settings" className="font-medium text-[#C8E664] hover:underline">
                {t('debt.goSettings')}
              </Link>
            </p>
          ) : loading ? (
            <LoadingRegion label={t('common.loading')}>
              <Skeleton className="h-40 rounded-xl" />
            </LoadingRegion>
          ) : table ? (
            <>
              <DebtTable table={table} onRequestMarkPaid={requestMarkPaid} />
              {table.rows[0].kind === 'upcoming' && table.rows[0].netCents === 0 ? (
                <p className="mt-2 text-xs text-[#71717A]">{t('debt.noShiftsHint')}</p>
              ) : null}
              <div className="mt-6 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-sm font-semibold text-[#A1A1AA]">{t('debt.yourDebts')}</h2>
                  <Select
                    label={t('debt.sortLabel')}
                    value={sortMode}
                    options={sortOptions}
                    onChange={(value) => setSortMode(value as DebtSortMode)}
                    className="sm:min-w-[14rem]"
                  />
                </div>
                {sortedDebts.length === 0 ? (
                  <p className="text-sm text-[#71717A]">{t('debt.empty')}</p>
                ) : (
                  sortedDebts.map((record) => {
                    const debt = debtById.get(record.id)
                    if (!debt) return null
                    return (
                      <DebtCard
                        key={debt.id}
                        debt={debt}
                        todayIso={todayIso}
                        onOpen={() => openEdit(debt)}
                      />
                    )
                  })
                )}
              </div>
            </>
          ) : null}
        </>
      )}
      {formOpen ? (
        <DebtForm
          key={editing?.id ?? 'new'}
          open
          initial={editing}
          sectionSuggestions={sectionSuggestions}
          onClose={() => setFormOpen(false)}
          onSave={async (body) => {
            if (editing) await update(editing.id, body)
            else await add(body)
          }}
          onDelete={editing ? async () => remove(editing.id) : undefined}
        />
      ) : null}
      <MarkPaidDialog
        open={markDialog !== null}
        occurrence={markDialog?.occurrence ?? null}
        undo={markDialog?.undo ?? false}
        onClose={() => setMarkDialog(null)}
        onConfirm={async () => {
          if (!markDialog) return
          const { occurrence, undo } = markDialog
          await markPaid(occurrence.debtId, occurrence.installment, !undo)
        }}
      />
    </>
  )
}

export default Debt