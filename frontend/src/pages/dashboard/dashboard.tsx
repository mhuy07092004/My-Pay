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
import { formatMoney, parseIsoDate, startOfDay, toIsoDate } from '../../lib/timesheet'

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

  return (
    <>
      <PageHeader
        title={t('dashboard.title')}
        description={t('dashboard.welcome', { name: user?.firstName })}
      />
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