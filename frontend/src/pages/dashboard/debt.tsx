import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { DebtCard } from '../../../components/debt/debt_card'
import { DebtForm } from '../../../components/debt/debt_form'
import { DebtTable } from '../../../components/debt/debt_table'
import { Button } from '../../../components/button/button'
import { PageHeader } from '../../../components/layout/page_header'
import { Select } from '../../../components/select/select'
import { LoadError } from '../../../components/skeleton/load_error'
import { LoadingRegion, Skeleton } from '../../../components/skeleton/skeleton'
import { useAuth } from '../../context/AuthContext'
import { usePayData } from '../../context/PayDataContext'
import { useTimesheet } from '../../context/TimesheetContext'
import type { Debt } from '../../lib/api'
import {
  buildDebtTable,
  readPrimaryJobId,
  writePrimaryJobId,
  type DebtRecord,
} from '../../lib/debt'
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
  }
}

export function Debt() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const { rates } = usePayData()
  const { periods } = useTimesheet()
  const { debts, loading, error, retry, add, update, remove } = useDebts()
  const todayIso = useMemo(() => toIsoDate(startOfDay(new Date())), [])

  const activeJobs = useMemo(() => rates.filter((rate) => !rate.archived), [rates])

  const [primaryJobOverride, setPrimaryJobOverride] = useState<string | null>(null)

  const primaryJobId = useMemo(() => {
    if (activeJobs.length === 0) return ''
    if (primaryJobOverride && activeJobs.some((j) => j.id === primaryJobOverride)) {
      return primaryJobOverride
    }
    const stored = readPrimaryJobId(user?.email ?? null)
    if (stored && activeJobs.some((j) => j.id === stored)) return stored
    return activeJobs[0].id
  }, [activeJobs, primaryJobOverride, user?.email])

  const primaryJob = useMemo(
    () => activeJobs.find((j) => j.id === primaryJobId) ?? activeJobs[0] ?? null,
    [activeJobs, primaryJobId],
  )

  function onPrimaryJobChange(jobId: string) {
    setPrimaryJobOverride(jobId)
    if (user?.email) writePrimaryJobId(user.email, jobId)
  }

  const debtRecords = useMemo(() => debts.map(toRecord), [debts])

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
    <div className="flex flex-wrap items-center gap-2">
      {activeJobs.length > 1 ? (
        <Select
          label={t('debt.primaryJob')}
          value={primaryJob?.id ?? ''}
          options={activeJobs.map((j) => ({ value: j.id, label: j.name }))}
          onChange={onPrimaryJobChange}
          className="min-w-[10rem]"
        />
      ) : null}
      <Button type="button" size="sm" onClick={openAdd}>
        {t('debt.addNew')}
      </Button>
    </div>
  )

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
                      onEdit={() => openEdit(debt)}
                      onDelete={() => remove(debt.id)}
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
          onClose={() => setFormOpen(false)}
          onSave={async (body) => {
            if (editing) await update(editing.id, body)
            else await add(body)
          }}
        />
      ) : null}
    </>
  )
}

export default Debt