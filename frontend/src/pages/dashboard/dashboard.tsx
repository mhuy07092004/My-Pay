import { checkinWindow, disposableCents, periodFor } from '@my-pay/engine'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/button/button'
import { Card } from '../../../components/card/card'
import { PageHeader } from '../../../components/layout/page_header'
import { LoadError } from '../../../components/skeleton/load_error'
import { LoadingRegion } from '../../../components/skeleton/skeleton'
import { PeriodCard, PeriodCardSkeleton } from '../../../components/timesheet/period_card'
import { useAuth } from '../../context/AuthContext'
import { usePayData } from '../../context/PayDataContext'
import { useTimesheet } from '../../context/TimesheetContext'
import { HTML_LANG, isAppLanguage } from '../../i18n/config'
import { jobColorMap } from '../../lib/calendar'
import { toReportContext } from '../../lib/pay'
import { cycleStartFor, summarizeRangeFromPeriods } from '../../lib/report'
import { SavingCheckinBanner } from '../../../components/calculator/saving_checkin_banner'
import { buildDebtTable, type DebtRecord } from '../../lib/debt'
import { useDebts, useSavingPlanner } from '../../lib/queries'
import { toCents } from '../../lib/rates'
import { formatMoney, parseIsoDate, startOfDay, toIsoDate } from '../../lib/timesheet'
import type { Debt } from '../../lib/api'

function formatWorkedHours(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

export function Dashboard() {
  const { user } = useAuth()
  const { periods, loading, error, retry } = useTimesheet()
  const { profile, rates, taxContext, holidays } = usePayData()
  const jobColors = useMemo(() => jobColorMap(rates), [rates])
  const { t, i18n } = useTranslation()
  const locale = isAppLanguage(i18n.language) ? HTML_LANG[i18n.language] : 'en'
  const today = useMemo(() => toIsoDate(startOfDay(new Date())), [])

  const yearStart = profile?.yearStart ?? 'financial'
  const fromIso = useMemo(() => cycleStartFor(today, yearStart), [today, yearStart])

  const cycleLabel = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
    return fmt.format(parseIsoDate(fromIso))
  }, [fromIso, locale])

  const summary = useMemo(() => {
    if (loading || error) return null
    return summarizeRangeFromPeriods(
      periods,
      fromIso,
      today,
      toReportContext(taxContext, holidays),
    )
  }, [loading, error, periods, fromIso, today, taxContext, holidays])

  const recent = useMemo(
    () => [...periods].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate)).slice(0, 3),
    [periods],
  )

  const cycleHint = t('dashboard.since', { date: cycleLabel })

  const planner = useSavingPlanner()
  const { debts } = useDebts()

  const primaryJob = useMemo(
    () => rates.find((job) => !job.archived && job.isPrimary) ?? null,
    [rates],
  )

  const debtRecords = useMemo(
    (): DebtRecord[] =>
      debts.map((debt: Debt) => ({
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
      })),
    [debts],
  )

  const plannerTable = useMemo(() => {
    if (!primaryJob) return null
    return buildDebtTable({
      jobId: primaryJob.id,
      schedule: {
        scheduleStart: primaryJob.scheduleStart,
        payDate: primaryJob.payDate,
        payCycle: primaryJob.payCycle,
      },
      jobName: primaryJob.name,
      todayIso: today,
      periods,
      debts: debtRecords,
    })
  }, [primaryJob, today, periods, debtRecords])

  const homeCheckin = useMemo(() => {
    if (!primaryJob || !plannerTable) return null
    const paySchedule = {
      payCycle: primaryJob.payCycle,
      startDate: primaryJob.scheduleStart,
      payDate: primaryJob.payDate,
    }
    const plan = planner.plans.find((p) => p.payday === plannerTable.upcomingPayday) ?? null
    const window = checkinWindow(paySchedule, today, Boolean(plan?.checkinOn))
    const disposable = disposableCents(plannerTable.netCents, plannerTable.fixedCents)
    const fmt = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' })
    return {
      window,
      plan,
      disposable,
      paydayLabel: fmt.format(new Date(plannerTable.upcomingPayday + 'T12:00:00')),
      bounds: periodFor(paySchedule, today),
      table: plannerTable,
    }
  }, [primaryJob, plannerTable, planner.plans, today, locale])

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.welcome', { name: user?.firstName })}
      />
      {homeCheckin?.window.due ? (
        <SavingCheckinBanner
          open
          paydayLabel={homeCheckin.paydayLabel}
          planMode={homeCheckin.plan?.mode ?? null}
          customCents={homeCheckin.plan?.customCents ?? null}
          disposableCents={homeCheckin.disposable}
          state={planner.state}
          needsPlan={!homeCheckin.plan?.mode}
          onSaveCheckin={async (leftoverDollars) => {
            if (!homeCheckin.plan?.mode || !homeCheckin.table) return
            await planner.checkin(homeCheckin.table.upcomingPayday, {
              mode: homeCheckin.plan.mode,
              customCents: homeCheckin.plan.customCents,
              leftoverCents: Math.round(leftoverDollars * 100),
              checkinOn: today,
              netCents: homeCheckin.table.netCents,
              fixedCents: homeCheckin.table.fixedCents,
              periodStart: homeCheckin.bounds.startDate,
              periodEnd: homeCheckin.bounds.endDate,
            })
          }}
        />
      ) : null}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-4">
          <Card
            label={t('dashboard.totalEarning')}
            value={summary === null ? (error ? '—' : null) : formatMoney(summary.gross)}
            prefix={summary === null ? undefined : '$'}
            valueClassName="text-[#C8E664]"
            className="[&>p:nth-of-type(2)]:text-4xl"
            hint={summary ? cycleHint : undefined}
          />
          <Card
            label={t('dashboard.taxEstimated')}
            value={summary === null ? (error ? '—' : null) : formatMoney(summary.tax)}
            prefix={summary === null ? undefined : '$'}
            valueClassName="text-[#F4F4F5]"
            hint={summary ? cycleHint : undefined}
          />
          <Card
            label={t('dashboard.totalHours')}
            value={
              summary === null ? (error ? '—' : null) : formatWorkedHours(summary.minutes)
            }
            valueClassName="text-[#F4F4F5]"
            hint={summary ? cycleHint : undefined}
          />
          <Button
            to="/dashboard/timesheet"
            size="lg"
            className="w-full bg-[#C8E664]! text-black hover:bg-[#B5D350]!"
          >
            {t('timesheet.addNewShifts')}
          </Button>
        </div>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#A1A1AA]">
              {t('dashboard.recentPeriods')}
            </h2>
            <Link
              to="/dashboard/payslip"
              className="-mr-2 inline-flex min-h-11 items-center px-2 text-sm font-medium text-[#C8E664] hover:text-[#B5D350]"
            >
              {t('dashboard.viewAll')} →
            </Link>
          </div>
          {loading ? (
            <LoadingRegion label={t('common.loading')}>
              <div className="space-y-3">
                <PeriodCardSkeleton />
                <PeriodCardSkeleton />
                <PeriodCardSkeleton />
              </div>
            </LoadingRegion>
          ) : error ? (
            <LoadError onRetry={retry} />
          ) : recent.length === 0 ? (
            <p className="text-[#A1A1AA]">{t('timesheet.periods.empty')}</p>
          ) : (
            <div className="space-y-3">
              {recent.map((period) => (
                <PeriodCard
                  key={period.id}
                  id={period.id}
                  jobName={rates.find((rate) => rate.id === period.jobId)?.name ?? ''}
                  jobColor={jobColors.get(period.jobId) ?? '#C8E664'}
                  paymentDate={period.paymentDate}
                  start={period.start}
                  end={period.end}
                  income={period.totals?.income ?? 0}
                  net={period.totals?.net ?? 0}
                  minutes={period.totals?.minutes ?? 0}
                  payCycle={period.payCycle ?? 'fortnightly'}
                  actual={period.actual}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  )
}

export default Dashboard