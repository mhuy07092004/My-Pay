// @vitest-environment jsdom
import { DEFAULT_TAX_PROFILE, PAYG_2026_27 } from '@my-pay/engine'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '../../src/i18n'
import { getBootstrap, savePayslip, type PayslipInput } from '../../src/lib/api'
import { periodFromPayload } from '../../src/lib/pay'
import { supabase } from '../../src/lib/supabaseClient'
import type { Period } from '../../src/lib/timesheet'
import { PayslipSheet } from './payslip_sheet'

vi.mock('../../src/lib/mock/flag', () => ({ USE_MOCK: true }))

const shift = { checkIn: '09:00', checkOut: '17:00', breakMinutes: 0, rateId: 'job' }
const period: Period = {
  id: 'period', jobId: 'job', start: '2026-11-02', end: '2026-11-08', paymentDate: '2026-11-10',
  shifts: { '2026-11-02': shift, '2026-11-07': shift },
  totals: { income: 500.01, tax: 60, net: 440.01, minutes: 960 },
}
const taxContext = { jobTax: [], profile: DEFAULT_TAX_PROFILE, coeffSets: [PAYG_2026_27] }

function open(p: Period = period, onSave = vi.fn<(input: PayslipInput) => Promise<void>>()) {
  return render(<PayslipSheet period={p} rates={[]} rateOf={() => undefined} taxContext={taxContext}
    holidays={[]} jobColor="#fff" onClose={() => {}} onSave={onSave} />)
}

const input = (name: string) => screen.getByRole<HTMLInputElement>('textbox', { name })
const enter = (name: string, value: string) => fireEvent.change(input(name), { target: { value } })
const diff = (name: string) => input(name).closest('tr')!.cells[3].textContent
const totalDiff = () => screen.getByText('Tổng giờ').closest('tr')!.cells[3].textContent

beforeEach(async () => { await i18n.changeLanguage('vn') })
afterEach(cleanup)

describe('payslip reconciliation', () => {
  it('distinguishes blank, zero, comma and dot hours; waits for every visible category', () => {
    open()
    expect(diff('Saturday')).toBe('—')
    expect(totalDiff()).toBe('—')
    enter('Saturday', '0')
    expect(diff('Saturday')).toBe('−8 giờ')
    expect(totalDiff()).toBe('—')
    for (const decimal of ['7,5', '7.5']) {
      enter('Saturday', decimal)
      expect(diff('Saturday')).toBe('−0,5 giờ')
    }
    enter('Ordinary Hour', '8')
    expect(totalDiff()).toBe('−0,5 giờ')
    enter('Saturday', '')
    expect(diff('Saturday')).toBe('—')
    expect(totalDiff()).toBe('—')
  })

  it('compares cents independently and comments only on entered amounts', () => {
    open()
    const gross = 'Lương trước thuế (gross)'
    const payg = 'Thuế đã khấu trừ (PAYG)'
    const net = 'Số tiền thực nhận'
    expect(diff(gross)).toBe('—')
    expect(diff(payg)).toBe('—')
    enter(gross, '500,01')
    enter(payg, '80')
    expect(diff(gross)).toBe('$0,00')
    expect(diff(payg)).toBe('+$20,00')
    expect(screen.getByText('Gross khớp; PAYG trên phiếu lương cao hơn ước tính $20,00.')).toBeTruthy()
    expect(input(net).value).toBe('')
    expect(diff(net)).toBe('—')
    enter(net, '440.00')
    expect(diff(net)).toBe('−$0,01')
    enter(payg, '0')
    expect(diff(payg)).toBe('−$60,00')
  })

  it('saves only net from a legacy payslip and clears it explicitly', async () => {
    const onSave = vi.fn<(patch: PayslipInput) => Promise<void>>()
    open({ ...period, actual: 123.45 }, onSave)
    const net = 'Số tiền thực nhận'
    expect(input(net).value).toBe('123.45')
    enter(net, '0')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phiếu lương' }))
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ actualCents: 0 }))
    enter(net, '')
    fireEvent.click(screen.getByRole('button', { name: 'Lưu phiếu lương' }))
    await waitFor(() => expect(onSave).toHaveBeenLastCalledWith({ actualCents: null }))
  })

  it('does not silently clear malformed input or drop untouched legacy minutes', async () => {
    const onSave = vi.fn<(patch: PayslipInput) => Promise<void>>()
    open({ ...period, actualMinutes: { weekday: 2473, saturday: 450 } }, onSave)
    const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Lưu phiếu lương' })
    enter('Saturday', '7,,5')
    expect(diff('Saturday')).toBe('—')
    expect(save.disabled).toBe(true)
    fireEvent.click(save)
    expect(onSave).not.toHaveBeenCalled()
    enter('Saturday', '')
    fireEvent.click(save)
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ actualMinutes: { weekday: 2473 } }))
  })

  it('round-trips explicit zeros and clears through the form, API client and mock bootstrap', async () => {
    await i18n.changeLanguage('en')
    await supabase.auth.signInWithPassword({ email: 'demo@mypay.test', password: 'demopass' })
    async function reload() {
      const { periods, jobs, taxProfile, coeffSets, holidays } = await getBootstrap()
      return periodFromPayload(periods[0], { jobs, profile: taxProfile, coeffSets, holidays })
    }
    const saved = await reload()
    const onSave = vi.fn(async (patch: PayslipInput) => { await savePayslip(saved.id, patch) })
    async function saveAndReopen() {
      fireEvent.click(screen.getByRole('button', { name: 'Save payslip' }))
      await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1))
      await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save payslip' }).disabled).toBe(false))
      expect(screen.queryByRole('alert')).toBeNull()
      onSave.mockClear()
      cleanup()
      open(await reload(), onSave)
    }

    open(saved, onSave)
    expect(input('Net amount received').value).toBe('820')
    expect(input('Gross pay (before tax)').value).toBe('')
    fireEvent.click(screen.getByRole('button', { name: '+ Sunday' }))
    enter('Sunday', '0')
    enter('Saturday', '7,5')
    enter('Tax withheld (PAYG)', '0')
    enter('Gross pay (before tax)', '500.01')
    enter('Net amount received', '0')
    await saveAndReopen()
    expect(input('Saturday').value).toBe('7.5')
    expect(input('Sunday').value).toBe('0')
    expect(input('Ordinary Hour').value).toBe('')
    expect(input('Gross pay (before tax)').value).toBe('500.01')
    expect(input('Tax withheld (PAYG)').value).toBe('0')
    expect(input('Net amount received').value).toBe('0')
    for (const name of ['Sunday', 'Saturday', 'Gross pay (before tax)', 'Tax withheld (PAYG)']) enter(name, '')
    await saveAndReopen()
    expect(diff('Saturday')).toBe('—')
    expect(screen.queryByRole('textbox', { name: 'Sunday' })).toBeNull()
    expect(diff('Gross pay (before tax)')).toBe('—')
    expect(diff('Tax withheld (PAYG)')).toBe('—')
    expect(input('Net amount received').value).toBe('0')
  })
})
