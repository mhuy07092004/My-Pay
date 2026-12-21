import { addDaysIso, cycleLength, isValidSchedule, periodFor } from '@my-pay/engine'
import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { DatePicker } from '../date_picker/date_picker'
import { usePayData } from '../../src/context/PayDataContext'
import { useTimesheet } from '../../src/context/TimesheetContext'
import { toIsoDate } from '../../src/lib/timesheet'
import { getAwardRate } from '../../src/lib/api'
import {
  CUSTOM_ID,
  EMPTY_PAY,
  findBandOverlaps,
  AWARD_CODES,
  DEFAULT_AWARD,
  hasBandOverlaps,
  isAwardCode,
  LEVELS_BY_AWARD,
  newBandId,
  overlappingDaysForBand,
  STATUS_OPTIONS,
  type PayRates,
  type RateBandForm,
  type SavedRate,
} from '../../src/lib/rates'
import { Button } from '../button/button'
import { MoneyField } from '../input/money_field'
import { TextInput } from '../input/text_input'
import { Select } from '../select/select'
import { TimeInput } from '../time_input/time_input'

type RateFormProps = {
  initial?: SavedRate
  onConfirm: (rate: SavedRate) => Promise<void>
  onCancel: () => void
}

const DAY_LABELS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

function defaultSchedule() {
  const today = new Date()
  const monday = new Date(today)
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7))
  const start = toIsoDate(monday)
  return { start, pay: addDaysIso(start, 13) }
}

function minutesToTime(minute: number): string {
  const h = Math.floor(minute / 60) % 24
  const m = minute % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function timeToMinutesLocal(time: string): number {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

export function RateForm({ initial, onConfirm, onCancel }: RateFormProps) {
  const { t } = useTranslation()
  const { rates, taxProfile } = usePayData()
  const { periods } = useTimesheet()
  const defaults = defaultSchedule()
  const [rateId, setRateId] = useState(
    initial?.kind === 'custom' ? CUSTOM_ID : isAwardCode(initial?.award) ? initial.award : DEFAULT_AWARD,
  )
  const [customName, setCustomName] = useState(initial?.name ?? '')
  const [status, setStatus] = useState(initial?.status ?? '')
  const [level, setLevel] = useState(initial?.level ?? '')
  const [age, setAge] = useState(initial?.age ?? '')
  const [pay, setPay] = useState<PayRates>(initial?.pay ?? EMPTY_PAY)
  const [overtime, setOvertime] = useState(initial?.overtimeEnabled ?? false)
  const [payCycle, setPayCycle] = useState<'weekly' | 'fortnightly'>(initial?.payCycle ?? 'fortnightly')
  const [scheduleStart, setScheduleStart] = useState(initial?.scheduleStart || defaults.start)
  const [payDate, setPayDate] = useState(initial?.payDate || defaults.pay)
  const activeRates = rates.filter((rate) => !rate.archived)
  const soleActiveJob = activeRates.length === 1 && activeRates[0]?.id === initial?.id
  const firstJob = !initial && activeRates.length === 0
  const [isPrimary, setIsPrimary] = useState(
    initial?.isPrimary ?? soleActiveJob ?? firstJob,
  )
  const isForeign = taxProfile.residency === 'foreign'
  const [claimTft, setClaimTft] = useState(
    initial?.claimsTaxFreeThreshold ??
      (!isForeign && rates.filter((r) => !r.archived).every((r) => !r.claimsTaxFreeThreshold)),
  )
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const busy = useRef(false)
  const lookup = useRef(0)

  const isCustom = rateId === CUSTOM_ID
  const awardCode = isAwardCode(rateId) ? rateId : DEFAULT_AWARD
  const levelOptions = LEVELS_BY_AWARD[awardCode]

  function recompute(s: string, l: string, a: string, award: string = rateId) {
    const ticket = ++lookup.current
    if (s && l && a && isAwardCode(award)) {
      getAwardRate(award, s, l, Number(a))
        .then((next) => {
          if (ticket === lookup.current) setPay(next)
        })
        .catch(() => {
          if (ticket === lookup.current) setPay(EMPTY_PAY)
        })
    } else {
      setPay(EMPTY_PAY)
    }
  }

  function changeRate(id: string) {
    setRateId(id)
    lookup.current++
    setPay(EMPTY_PAY)
    if (isAwardCode(id)) {
      const nextLevel = LEVELS_BY_AWARD[id].includes(level) ? level : ''
      setLevel(nextLevel)
      recompute(status, nextLevel, age, id)
    }
  }

  const setOt = (key: keyof PayRates['overtime'], v: number) =>
    setPay((p) => ({ ...p, overtime: { ...p.overtime, [key]: v } }))

  const updateBand = (id: string, patch: Partial<RateBandForm>) => {
    setPay((p) => ({
      ...p,
      bands: p.bands.map((band) => (band.id === id ? { ...band, ...patch } : band)),
    }))
  }

  const removeBand = (id: string) => {
    setPay((p) => ({ ...p, bands: p.bands.filter((band) => band.id !== id) }))
  }

  const addBand = () => {
    setPay((p) => ({
      ...p,
      bands: [
        ...p.bands,
        {
          id: newBandId(),
          name: t('settings.rates.bandNew'),
          days: [1, 2, 3, 4, 5],
          startMinute: 18 * 60,
          endMinute: 22 * 60,
          rate: p.base || 0,
        },
      ],
    }))
  }

  const awardLabel = t(`settings.rates.award.${awardCode}`)
  const name = customName.trim() || (isCustom ? '' : awardLabel)
  const bandOverlaps = useMemo(() => findBandOverlaps(pay.bands), [pay.bands])
  const bandsOk = !hasBandOverlaps(pay.bands)
  const schedule = { payCycle, startDate: scheduleStart, payDate }
  const scheduleOk = Boolean(scheduleStart && payDate && isValidSchedule(schedule))
  const preview = scheduleOk ? periodFor(schedule, scheduleStart) : null
  const nextPreview = preview ? periodFor(schedule, addDaysIso(preview.endDate, 1)) : null
  const scheduleChanged =
    Boolean(initial) &&
    (payCycle !== initial?.payCycle || scheduleStart !== initial?.scheduleStart || payDate !== initial?.payDate)
  const hasShifts = Boolean(
    initial && periods.some((period) => period.jobId === initial.id && Object.keys(period.shifts).length > 0),
  )
  const otherClaim = rates.some(
    (rate) => rate.id !== initial?.id && !rate.archived && rate.claimsTaxFreeThreshold,
  )
  const canConfirm =
    (isCustom ? name !== '' : Boolean(status && level && age)) && scheduleOk && bandsOk

  const pick = [{ value: '', label: t('settings.rates.select') }]

  async function handleConfirm() {
    if (busy.current || !bandsOk) return
    busy.current = true
    setSaving(true)
    setFailed(false)
    try {
      await onConfirm({
        id: initial?.id ?? '',
        name,
        pay,
        overtimeEnabled: overtime,
        kind: isCustom ? 'custom' : 'preset',
        award: isCustom ? DEFAULT_AWARD : awardCode,
        status,
        level,
        age,
        claimsTaxFreeThreshold: !isForeign && claimTft,
        isPrimary,
        payCycle,
        scheduleStart,
        payDate,
      })
    } catch {
      setFailed(true)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  return (
    <div className="mt-4 rounded-xl border border-[#27272A] bg-[#09090B] p-4 sm:p-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Select
          label={t('settings.rates.rate')}
          value={rateId}
          options={[
            ...AWARD_CODES.map((code) => ({ value: code, label: t(`settings.rates.award.${code}`) })),
            { value: CUSTOM_ID, label: t('settings.rates.custom') },
          ]}
          onChange={changeRate}
        />
        <TextInput
          label={t('settings.rates.name')}
          placeholder={isCustom ? t('settings.rates.namePlaceholder') : awardLabel}
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
        />
        {isCustom ? null : (
          <>
            <Select
              label={t('settings.rates.status')}
              value={status}
              options={[
                ...pick,
                ...STATUS_OPTIONS.map((s) => ({
                  value: s,
                  label: t(`settings.rates.${s}`),
                })),
              ]}
              onChange={(v) => {
                setStatus(v)
                recompute(v, level, age)
              }}
            />
            <Select
              label={t('settings.rates.level')}
              value={level}
              options={[
                ...pick,
                ...levelOptions.map((l) => ({
                  value: l,
                  label: l === '0' ? t('settings.rates.introductory') : l,
                })),
              ]}
              onChange={(v) => {
                setLevel(v)
                recompute(status, v, age)
              }}
            />
            <TextInput
              label={t('settings.rates.ages')}
              inputMode="numeric"
              value={age}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 3)
                setAge(v)
                recompute(status, level, v)
              }}
            />
          </>
        )}
      </div>
      {!isCustom && levelOptions.length === 0 ? (
        <p className="mt-2 text-xs text-[#FCD34D]">{t('settings.rates.noAwardData')}</p>
      ) : null}

      <h3 className="mt-6 text-sm font-semibold text-[#A1A1AA]">
        {t('settings.rates.ordinary')}
      </h3>
      <p className="mt-1 text-xs text-[#71717A]">{t('settings.rates.bandsHint')}</p>
      <div className="mt-3 max-w-xs">
        <MoneyField
          label={t('settings.rates.baseRate')}
          value={pay.base}
          onChange={(v) => setPay((p) => ({ ...p, base: v }))}
        />
      </div>

      <ul className="mt-4 space-y-4">
        {pay.bands.map((band) => {
          const overlapDays = overlappingDaysForBand(band.id, bandOverlaps)
          const bandHasOverlap = overlapDays.size > 0
          const conflicts = bandOverlaps.get(band.id) ?? []
          return (
          <li
            key={band.id}
            className={
              bandHasOverlap
                ? 'rounded-lg border border-[#EF4444] bg-[#18181B] p-4 ring-1 ring-[#EF4444]/40'
                : 'rounded-lg border border-[#27272A] bg-[#18181B] p-4'
            }
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <TextInput
                label={t('settings.rates.bandName')}
                value={band.name}
                onChange={(e) => updateBand(band.id, { name: e.target.value })}
              />
              <Button variant="white" size="sm" className="mt-6 shrink-0" onClick={() => removeBand(band.id)}>
                {t('settings.rates.bandRemove')}
              </Button>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {DAY_LABELS.map((label, dow) => {
                const on = band.days.includes(dow)
                const dayOverlap = on && overlapDays.has(dow)
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      const days = on
                        ? band.days.filter((d) => d !== dow)
                        : [...band.days, dow].sort((a, b) => a - b)
                      updateBand(band.id, { days })
                    }}
                    className={
                      dayOverlap
                        ? 'rounded-full bg-[#450A0A] px-2.5 py-1 text-xs font-semibold text-[#FCA5A5] ring-1 ring-[#EF4444]'
                        : on
                          ? 'rounded-full bg-[#2A3018] px-2.5 py-1 text-xs font-semibold text-[#C8E664]'
                          : 'rounded-full border border-[#27272A] px-2.5 py-1 text-xs text-[#71717A]'
                    }
                  >
                    {t(`settings.rates.day.${label}`)}
                  </button>
                )
              })}
            </div>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <TimeInput
                label={t('settings.rates.bandFrom')}
                value={minutesToTime(band.startMinute)}
                onChange={(value) => updateBand(band.id, { startMinute: timeToMinutesLocal(value) })}
              />
              <TimeInput
                label={t('settings.rates.bandTo')}
                value={minutesToTime(band.endMinute >= 1440 ? 0 : band.endMinute)}
                onChange={(value) => updateBand(band.id, { endMinute: timeToMinutesLocal(value) })}
              />
              <MoneyField
                label={t('settings.rates.bandRate')}
                value={band.rate}
                onChange={(v) => updateBand(band.id, { rate: v })}
              />
            </div>
            {conflicts.length > 0 ? (
              <ul className="mt-3 space-y-1" role="alert">
                {conflicts.map((conflict) => (
                  <li key={conflict.otherBandId} className="text-xs text-[#EF4444]">
                    {t('settings.rates.bandOverlapWith', {
                      days: conflict.days
                        .map((dow) => t(`settings.rates.day.${DAY_LABELS[dow]}`))
                        .join(', '),
                      name: conflict.otherBandName,
                    })}
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        )})}
      </ul>
      <Button variant="white" className="mt-3" onClick={addBand}>
        + {t('settings.rates.bandAdd')}
      </Button>

      <div className="mt-4 max-w-xs">
        <MoneyField
          label={t('settings.rates.publicHoliday')}
          value={pay.publicHoliday}
          onChange={(v) => setPay((p) => ({ ...p, publicHoliday: v }))}
        />
      </div>

      <label className="mt-6 flex cursor-pointer items-center gap-2 text-sm text-[#F4F4F5]">
        <input
          type="checkbox"
          checked={overtime}
          onChange={(e) => setOvertime(e.target.checked)}
          className="h-5 w-5 accent-[#C8E664] sm:h-4 sm:w-4"
        />
        {t('settings.rates.overtime')}
      </label>
      {overtime ? (
        <div className="mt-3 grid gap-x-8 gap-y-1 md:grid-cols-2">
          <MoneyField label={t('settings.rates.first2')} value={pay.overtime.first2} onChange={(v) => setOt('first2', v)} />
          <MoneyField label={t('settings.rates.after2')} value={pay.overtime.after2} onChange={(v) => setOt('after2', v)} />
          <MoneyField label={t('settings.rates.sunday')} value={pay.overtime.sunday} onChange={(v) => setOt('sunday', v)} />
          <MoneyField label={t('settings.rates.publicHoliday')} value={pay.overtime.publicHoliday} onChange={(v) => setOt('publicHoliday', v)} />
        </div>
      ) : null}

      <h3 className="mt-6 text-sm font-semibold text-[#A1A1AA]">{t('settings.rates.scheduleTitle')}</h3>
      <div className="mt-3 rounded-lg border border-[#27272A] bg-[#18181B] p-4">
        <label className="flex cursor-pointer items-start gap-3 text-sm text-[#F4F4F5]">
          <input
            type="checkbox"
            checked={isPrimary}
            disabled={soleActiveJob || firstJob}
            onChange={(e) => setIsPrimary(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-[#C8E664] sm:h-4 sm:w-4"
          />
          <span>
            <span className="font-medium">{t('settings.rates.claimPrimary')}</span>
            <span className="mt-1 block text-xs font-normal text-[#71717A]">
              {t('settings.rates.claimPrimaryHint')}
            </span>
          </span>
        </label>
      </div>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <Select
          label={t('settings.rates.payCycle')}
          value={payCycle}
          options={[
            { value: 'weekly', label: t('settings.tax.weekly') },
            { value: 'fortnightly', label: t('settings.tax.fortnightly') },
          ]}
          onChange={(value) => {
            const next = value as 'weekly' | 'fortnightly'
            setPayCycle(next)
            if (scheduleStart) setPayDate(addDaysIso(scheduleStart, cycleLength(next) - 1))
          }}
        />
        <DatePicker label={t('settings.rates.scheduleStart')} value={scheduleStart} onChange={setScheduleStart} />
        <DatePicker label={t('settings.rates.payDate')} value={payDate} onChange={setPayDate} />
      </div>
      {preview && nextPreview ? (
        <p className="mt-2 text-xs text-[#A1A1AA]">
          {t('settings.rates.schedulePreview', {
            start: preview.startDate,
            end: preview.endDate,
            pay: preview.paymentDate,
            nextPay: nextPreview.paymentDate,
          })}
        </p>
      ) : (
        <p className="mt-2 text-xs text-[#EF4444]">{t('settings.rates.scheduleInvalid')}</p>
      )}
      {scheduleChanged && hasShifts ? (
        <p className="mt-2 text-xs text-[#FCD34D]">{t('settings.rates.scheduleReshuffle')}</p>
      ) : null}

      {isForeign ? null : (
        <div className="mt-6">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-[#F4F4F5]">
            <input
              type="checkbox"
              checked={claimTft}
              onChange={(e) => setClaimTft(e.target.checked)}
              className="h-5 w-5 accent-[#C8E664] sm:h-4 sm:w-4"
            />
            {t('settings.rates.claimTaxFree')}
          </label>
          <p className="mt-1.5 text-xs text-[#71717A]">{t('settings.rates.claimTaxFreeHint')}</p>
          {claimTft && otherClaim ? (
            <p className="mt-2 text-xs text-[#FCD34D]">{t('settings.rates.claimTaxFreeWarn')}</p>
          ) : null}
        </div>
      )}

      {failed ? (
        <p className="mt-4 text-sm text-[#EF4444]" role="alert">
          {t('settings.rates.saveError')}
        </p>
      ) : null}

      <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Button variant="white" className="min-h-11 sm:min-h-0" onClick={onCancel}>
          {t('settings.rates.cancel')}
        </Button>
        <Button
          disabled={!canConfirm || saving}
          className="min-h-11 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-0"
          onClick={() => void handleConfirm()}
        >
          {t('settings.rates.confirm')}
        </Button>
      </div>
    </div>
  )
}