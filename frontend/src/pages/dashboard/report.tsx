import { useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { Card } from '../../../components/card/card'
import { DateRangePicker } from '../../../components/date_range_picker/date_range_picker'
import { PageHeader } from '../../../components/layout/page_header'
import { LoadError } from '../../../components/skeleton/load_error'
import { LoadingRegion } from '../../../components/skeleton/skeleton'
import { usePayData } from '../../context/PayDataContext'
import { useTimesheet } from '../../context/TimesheetContext'
import { jobColorMap, startOfMonth } from '../../lib/calendar'
import { toReportContext } from '../../lib/pay'
import { sortedKindKeys, summaryKindLabel } from '../../lib/rateLabels'
import { snapshotFromRate } from '../../lib/rates'
import { summarizeRangeFromPeriods } from '../../lib/report'
import {
  formatMoney,
  parseIsoDate,
  startOfDay,
  toIsoDate,
  type DateRange,
} from '../../lib/timesheet'

const LIME = 'text-[#C8E664]'
const NEUTRAL = 'text-[#F4F4F5]'

function formatWorkedHours(minutes: number): string {
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

function parseRangeFromParams(params: URLSearchParams): DateRange | null {
  const from = params.get('from')
  const to = params.get('to')
  if (!from || !to) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return null
  if (from > to) return null
  return { start: parseIsoDate(from), end: parseIsoDate(to) }
}

export function Report() {
  const { t } = useTranslation()
  const [searchParams, setSearchParams] = useSearchParams()
  const { periods, loading, error, retry } = useTimesheet()
  const { rates, taxContext, holidays } = usePayData()
  const jobColors = useMemo(() => jobColorMap(rates), [rates])

  const defaultRange = useMemo((): DateRange => {
    const now = startOfDay(new Date())
    const start = startOfMonth(now)
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0)
    return { start, end }
  }, [])

  const range = useMemo(
    () => parseRangeFromParams(searchParams) ?? defaultRange,
    [searchParams, defaultRange],
  )

  const fromIso = toIsoDate(range.start)
  const toIso = toIsoDate(range.end)

  const setRange = useCallback(
    (next: DateRange) => {
      const params = new URLSearchParams(searchParams)
      params.set('from', toIsoDate(next.start))
      params.set('to', toIsoDate(next.end))
      setSearchParams(params, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const summary = useMemo(() => {
    if (loading || error) return null
    return summarizeRangeFromPeriods(
      periods,
      fromIso,
      toIso,
      toReportContext(taxContext, holidays),
    )
  }, [loading, error, periods, fromIso, toIso, taxContext, holidays])

  const jobRows = useMemo(() => {
    if (!summary) return []
    return Object.entries(summary.byJob)
      .map(([jobId, row]) => ({
        jobId,
        name: rates.find((rate) => rate.id === jobId)?.name ?? jobId,
        color: jobColors.get(jobId) ?? '#C8E664',
        ...row,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [summary, rates, jobColors])

  const none = '—'
  const text = (value: string) => (loading ? null : value)

  return (
    <>
      <PageHeader
        title={t('report.title')}
        actions={
          <DateRangePicker
            value={range}
            onChange={setRange}
            maxDays={Number.POSITIVE_INFINITY}
            allowSameDay
          />
        }
      />

      {error ? <LoadError onRetry={retry} /> : null}

      {error ? null : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          <Card
            layout="responsive"
            label={t('report.totalHours')}
            value={summary ? text(formatWorkedHours(summary.minutes)) : text(none)}
            valueClassName={NEUTRAL}
          />
          <Card
            layout="responsive"
            label={t('report.estimatedGross')}
            prefix={summary ? '$' : undefined}
            value={summary ? text(formatMoney(summary.gross)) : text(none)}
            valueClassName={LIME}
          />
        </div>
      )}

      {error || loading ? null : (
        <div className="mt-4 space-y-3">
          {jobRows.length === 0 ? (
            <p className="text-sm text-[#71717A]">{t('report.empty')}</p>
          ) : (
            jobRows.map((job) => (
              <section
                key={job.jobId}
                className="rounded-xl border border-[#27272A] bg-[#18181B] p-4 sm:p-5"
              >
                <h2 className="flex items-center gap-2 text-base font-semibold text-[#F4F4F5]">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: job.color }} />
                  {job.name}
                </h2>
                <ul className="mt-3 space-y-1.5 text-sm">
                  {sortedKindKeys(job.byKind).map((kind) => {
                    const saved = rates.find((rate) => rate.id === job.jobId)
                    const snap = saved ? snapshotFromRate(saved) : null
                    return (
                    <li key={kind} className="flex justify-between gap-3 text-[#A1A1AA]">
                      <span>{summaryKindLabel(kind, t, snap, saved?.pay.bands)}</span>
                      <span className="tabular-nums text-[#F4F4F5]">
                        {formatWorkedHours(job.byKind[kind] ?? 0)}
                      </span>
                    </li>
                  )})}
                </ul>
                <p className="mt-4 flex justify-between border-t border-[#27272A] pt-3 text-sm">
                  <span className="text-[#A1A1AA]">{t('report.jobTotal')}</span>
                  <span className="font-semibold tabular-nums text-[#C8E664]">
                    ${formatMoney(job.gross)}
                  </span>
                </p>
              </section>
            ))
          )}
        </div>
      )}

      {loading ? (
        <LoadingRegion label={t('common.loading')}>
          <div className="mt-4 h-24 rounded-xl border border-[#27272A] bg-[#18181B]" />
        </LoadingRegion>
      ) : null}
    </>
  )
}

export default Report