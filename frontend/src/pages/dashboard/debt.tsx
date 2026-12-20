import { checkinWindow, disposableCents, periodFor, recommendTiers } from '@my-pay/engine'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { SavingCheckinBanner } from '../../../components/calculator/saving_checkin_banner'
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
import { HTML_LANG, isAppLanguage } from '../../i18n/config'
import type { Debt, DebtInput, SavingTierMode } from '../../lib/api'
import {
  buildDebtTable,
  type DebtOccurrence,
  type DebtSortMode,
  type SortableDebt,
  sortDebts,
  VIRTUAL_RENT_ID,
} from '../../lib/debt'
import { useDebts, useSavingPlanner } from '../../lib/queries'
import { toCents } from '../../lib/rates'
import { startOfDay, toIsoDate } from '../../lib/timesheet'

function toRecord(debt: Debt): SortableDebt {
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
    createdAt: debt.createdAt,
  }
}

export function Debt() {
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const { rates } = usePayData()
  const { periods } = useTimesheet()
  const { debts, loading, error, retry, add, update, remove, markPaid } = useDebts()
  const planner = useSavingPlanner()
  const todayIso = useMemo(() => toIsoDate(startOfDay(new Date())), [])

  const [otherExpanded, setOtherExpanded] = useState(false)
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
  const debtById = useMemo(() => new Map(debts.map((debt) => [debt.id, debt])), [debts])
  const managedDebts = useMemo(
    () => sortDebts(debtRecords.filter((record) => record.kind !== 'rent'), sortMode, todayIso),
    [debtRecords, sortMode, todayIso],
  )
  const sortOptions: { value: DebtSortMode; label: string }[] = [
    { value: 'newest', label: t('debt.sort.newest') },
    { value: 'oldest', label: t('debt.sort.oldest') },
    { value: 'remainingAsc', label: t('debt.sort.remainingAsc') },
    { value: 'remainingDesc', label: t('debt.sort.remainingDesc') },
    { value: 'amountDesc', label: t('debt.sort.amountDesc') },
    { value: 'amountAsc', label: t('debt.sort.amountAsc') },
  ]

  const sectionSuggestions = useMemo(
    () => debts.map((debt) => debt.section).filter((s): s is NonNullable<typeof s> => Boolean(s)),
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

  const paySchedule = useMemo(() => {
    if (!primaryJob) return null
    return {
      payCycle: primaryJob.payCycle,
      startDate: primaryJob.scheduleStart,
      payDate: primaryJob.payDate,
    }
  }, [primaryJob])

  const windowInfo = useMemo(() => {
    if (!paySchedule || !table) return null
    const plan = planner.plans.find((p) => p.payday === table.upcomingPayday) ?? null
    const hasCheckin = Boolean(plan?.checkinOn)
    return { ...checkinWindow(paySchedule, todayIso, hasCheckin), plan }
  }, [paySchedule, table, todayIso, planner.plans])

  const disposable = table ? disposableCents(table.netCents, table.fixedCents) : 0
  const plan = windowInfo?.plan ?? planner.plans.find((p) => p.payday === table?.upcomingPayday) ?? null
  const tiers = useMemo(
    () => recommendTiers(disposable, planner.state),
    [disposable, planner.state],
  )
  const savingCents = plan?.savingCents ?? 0

  const leftToSpendCents = table ? table.afterFixedCents - savingCents : 0

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Debt | null>(null)
  const [rentEdit, setRentEdit] = useState(false)

  function openAdd() {
    setEditing(null)
    setRentEdit(false)
    setFormOpen(true)
  }

  function openEdit(debt: Debt) {
    if (debt.id === VIRTUAL_RENT_ID || debt.kind === 'rent') {
      setRentEdit(true)
      setEditing(debts.find((d) => d.kind === 'rent') ?? debt)
    } else {
      setRentEdit(false)
      setEditing(debt)
    }
    setFormOpen(true)
  }

  function requestMarkPaid(occurrence: DebtOccurrence, paid: boolean) {
    if (occurrence.debtId === VIRTUAL_RENT_ID) return
    if (paid) setMarkDialog({ occurrence, undo: false })
    else setMarkDialog({ occurrence, undo: true })
  }

  async function handleSelectTier(mode: SavingTierMode, customCents?: number) {
    if (!table) return
    const result = await planner.savePlan(table.upcomingPayday, {
      mode,
      customCents: mode === 'custom' ? customCents : null,
      netCents: table.netCents,
      fixedCents: table.fixedCents,
    })
    void result
  }

  async function handleCheckin(leftoverDollars: number) {
    if (!table || !paySchedule || !plan?.mode) return
    const bounds = periodFor(paySchedule, todayIso)
    await planner.checkin(table.upcomingPayday, {
      mode: plan.mode,
      customCents: plan.customCents,
      leftoverCents: Math.round(leftoverDollars * 100),
      checkinOn: todayIso,
      netCents: table.netCents,
      fixedCents: table.fixedCents,
      periodStart: bounds.startDate,
      periodEnd: bounds.endDate,
    })
  }

  const paydayLabel = useMemo(() => {
    if (!table) return ''
    const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
    return fmt.format(new Date(table.upcomingPayday + 'T12:00:00'))
  }, [table, locale])

  function openRent() {
    setEditing(debts.find((d) => d.kind === 'rent') ?? null)
    setRentEdit(true)
    setFormOpen(true)
  }

  const headerActions = (
    <div className="flex items-center gap-2">
      <Button type="button" size="sm" variant="ghost" onClick={openRent}>
        {t('debt.rentLabel')}
      </Button>
      <Button type="button" size="sm" onClick={openAdd}>
        {t('debt.addNew')}
      </Button>
    </div>
  )

  const missingPrimary = activeJobs.length > 0 && !primaryJob

  return (
    <>
      <PageHeader title={t('debt.title')} description={t('debt.subtitle')} actions={headerActions} />
      {windowInfo?.due && table ? (
        <SavingCheckinBanner
          open
          paydayLabel={paydayLabel}
          planMode={plan?.mode ?? null}
          customCents={plan?.customCents ?? null}
          disposableCents={disposable}
          state={planner.state}
          needsPlan={!plan?.mode}
          onSaveCheckin={handleCheckin}
        />
      ) : null}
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
              <DebtTable
                table={table}
                otherExpanded={otherExpanded}
                onToggleOther={() => setOtherExpanded((v) => !v)}
                onRequestMarkPaid={requestMarkPaid}
                onEditDebt={openEdit}
                onDeleteDebt={async (debt) => {
                  await remove(debt.id)
                }}
                debtById={debtById}
                disposableCents={disposable}
                tiers={tiers}
                plan={plan}
                savingCents={savingCents}
                onSelectTier={handleSelectTier}
                leftToSpendCents={leftToSpendCents}
              />
              {table.rows[0].kind === 'upcoming' && table.rows[0].netCents === 0 ? (
                <p className="mt-2 text-xs text-[#71717A]">{t('debt.noShiftsHint')}</p>
              ) : null}
              <div className="mt-6 space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-sm font-semibold text-[#A1A1AA]">{t('debt.yourDebts')}</h2>
                  {managedDebts.length > 1 ? (
                    <Select
                      label={t('debt.sortLabel')}
                      value={sortMode}
                      options={sortOptions}
                      onChange={(value) => setSortMode(value as DebtSortMode)}
                      className="sm:min-w-[14rem]"
                    />
                  ) : null}
                </div>
                {managedDebts.length === 0 ? (
                  <p className="text-sm text-[#71717A]">{t('debt.empty')}</p>
                ) : (
                  managedDebts.map((record) => {
                    const debt = debtById.get(record.id)
                    if (!debt) return null
                    return (
                      <DebtCard
                        key={debt.id}
                        debt={debt}
                        todayIso={todayIso}
                        onEdit={() => openEdit(debt)}
                        onDelete={() => remove(debt.id)}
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
          key={editing?.id ?? (rentEdit ? 'rent' : 'new')}
          open
          initial={editing}
          rentMode={rentEdit || editing?.kind === 'rent'}
          sectionSuggestions={sectionSuggestions}
          onClose={() => setFormOpen(false)}
          onSave={async (body: DebtInput) => {
            if (editing && editing.id !== VIRTUAL_RENT_ID) await update(editing.id, body)
            else {
              await add(body)
              setOtherExpanded(true)
            }
          }}
          onDelete={
            editing && editing.kind !== 'rent' && editing.id !== VIRTUAL_RENT_ID
              ? async () => remove(editing.id)
              : undefined
          }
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