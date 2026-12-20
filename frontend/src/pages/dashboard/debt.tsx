import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { DebtCard } from '../../../components/debt/debt_card'
import { DebtForm } from '../../../components/debt/debt_form'
import { DebtTable } from '../../../components/debt/debt_table'
import { Button } from '../../../components/button/button'
import { PageHeader } from '../../../components/layout/page_header'
import { LoadError } from '../../../components/skeleton/load_error'
import { LoadingRegion, Skeleton } from '../../../components/skeleton/skeleton'
import { usePayData } from '../../context/PayDataContext'
import { useTimesheet } from '../../context/TimesheetContext'
import type { Debt } from '../../lib/api'
import { buildDebtTable, type DebtRecord } from '../../lib/debt'
import { useDebts } from '../../lib/queries'
import { toCents } from '../../lib/rates'
import { startOfDay, toIsoDate } from '../../lib/timesheet'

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

export function Debt() {
  const { t } = useTranslation()
  const { rates } = usePayData()
  const { periods } = useTimesheet()
  const { debts, loading, error, retry, add, update, remove } = useDebts()
  const todayIso = useMemo(() => toIsoDate(startOfDay(new Date())), [])

  const activeJobs = useMemo(() => rates.filter((rate) => !rate.archived), [rates])

  const primaryJob = useMemo(
    () => activeJobs.find((job) => job.isPrimary) ?? null,
    [activeJobs],
  )

  const debtRecords = useMemo(() => debts.map(toRecord), [debts])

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
              <DebtTable table={table} />
              {table.rows[0].kind === 'upcoming' && table.rows[0].netCents === 0 ? (
                <p className="mt-2 text-xs text-[#71717A]">{t('debt.noShiftsHint')}</p>
              ) : null}
              <div className="mt-6 space-y-3">
                <h2 className="text-sm font-semibold text-[#A1A1AA]">{t('debt.yourDebts')}</h2>
                {debts.length === 0 ? (
                  <p className="text-sm text-[#71717A]">{t('debt.empty')}</p>
                ) : (
                  debts.map((debt) => (
                    <DebtCard
                      key={debt.id}
                      debt={debt}
                      todayIso={todayIso}
                      onOpen={() => openEdit(debt)}
                    />
                  ))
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
    </>
  )
}

export default Debt