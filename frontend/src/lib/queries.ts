import type { CoeffSet, PublicHoliday } from '@my-pay/engine'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import {
  createDebt,
  createSaving,
  deleteDebt,
  deleteSaving,
  getBootstrap,
  listDebts,
  listSavings,
  setDebtInstallmentPaid,
  getSavingPlanner,
  saveSavingPlan,
  submitSavingCheckin,
  updateDebt,
  updateSaving,
  type BootstrapResponse,
  type Debt,
  type DebtInput,
  type PeriodPayload,
  type Profile,
  type Saving,
  type SavingPlan,
  type SavingPlannerState,
  type SavingTierMode,
  type TaxProfileDto,
} from './api'
import { readStoredBootstrap, writeStoredBootstrap } from './bootstrapStorage'
import { savedRateFromJob, type SavedRate } from './rates'

export type BootstrapCache = {
  profile: Profile
  taxProfile: TaxProfileDto
  jobs: SavedRate[]
  holidays: PublicHoliday[]
  coeffSets: CoeffSet[]
  periods: PeriodPayload[]
}

export function bootstrapKey(email: string | null) {
  return ['bootstrap', email] as const
}

export async function fetchBootstrap(): Promise<BootstrapCache> {
  const raw: BootstrapResponse = await getBootstrap()
  return { ...raw, jobs: raw.jobs.map(savedRateFromJob) }
}

/** Shows the last saved copy at once and refetches in the background. */
export function useBootstrap() {
  const { user } = useAuth()
  const email = user?.email ?? null
  return useQuery({
    queryKey: bootstrapKey(email),
    queryFn: async () => {
      const data = await fetchBootstrap()
      if (email) writeStoredBootstrap(email, data)
      return data
    },
    enabled: email !== null,
    initialData: () => (email ? readStoredBootstrap<BootstrapCache>(email) : undefined),
    initialDataUpdatedAt: 0,
  })
}

export function savingsKey(email: string | null) {
  return ['savings', email] as const
}

export function useSavings() {
  const { user } = useAuth()
  const email = user?.email ?? null
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: savingsKey(email),
    queryFn: listSavings,
    enabled: email !== null,
  })

  const patch = useCallback(
    (next: Saving[]) => {
      if (!email) return
      queryClient.setQueryData<Saving[]>(savingsKey(email), next)
    },
    [email, queryClient],
  )

  const add = useCallback(
    async (body: { name: string; price: number; note?: string }) => {
      const saving = await createSaving(body)
      patch([saving, ...(queryClient.getQueryData<Saving[]>(savingsKey(email)) ?? [])])
      return saving
    },
    [email, patch, queryClient],
  )

  const update = useCallback(
    async (id: string, body: { name: string; price: number; note?: string }) => {
      const saving = await updateSaving(id, body)
      const prev = queryClient.getQueryData<Saving[]>(savingsKey(email)) ?? []
      patch(prev.map((item) => (item.id === id ? saving : item)))
      return saving
    },
    [email, patch, queryClient],
  )

  const remove = useCallback(
    async (id: string) => {
      await deleteSaving(id)
      const prev = queryClient.getQueryData<Saving[]>(savingsKey(email)) ?? []
      patch(prev.filter((item) => item.id !== id))
    },
    [email, patch, queryClient],
  )

  return {
    savings: query.data ?? [],
    loading: query.isLoading,
    error: query.isError,
    add,
    update,
    remove,
    retry: () => void query.refetch(),
  }
}

export function debtsKey(email: string | null) {
  return ['debts', email] as const
}

export function useDebts() {
  const { user } = useAuth()
  const email = user?.email ?? null
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: debtsKey(email),
    queryFn: listDebts,
    enabled: email !== null,
  })

  const patch = useCallback(
    (next: Debt[]) => {
      if (!email) return
      queryClient.setQueryData<Debt[]>(debtsKey(email), next)
    },
    [email, queryClient],
  )

  const add = useCallback(
    async (body: DebtInput) => {
      const debt = await createDebt(body)
      patch([debt, ...(queryClient.getQueryData<Debt[]>(debtsKey(email)) ?? [])])
      return debt
    },
    [email, patch, queryClient],
  )

  const update = useCallback(
    async (id: string, body: DebtInput) => {
      const debt = await updateDebt(id, body)
      const prev = queryClient.getQueryData<Debt[]>(debtsKey(email)) ?? []
      patch(prev.map((item) => (item.id === id ? debt : item)))
      return debt
    },
    [email, patch, queryClient],
  )

  const remove = useCallback(
    async (id: string) => {
      await deleteDebt(id)
      const prev = queryClient.getQueryData<Debt[]>(debtsKey(email)) ?? []
      patch(prev.filter((item) => item.id !== id))
    },
    [email, patch, queryClient],
  )

  const markPaid = useCallback(
    async (id: string, installment: number, paid: boolean) => {
      const debt = await setDebtInstallmentPaid(id, installment, paid)
      const prev = queryClient.getQueryData<Debt[]>(debtsKey(email)) ?? []
      patch(prev.map((item) => (item.id === id ? debt : item)))
      return debt
    },
    [email, patch, queryClient],
  )

  return {
    debts: query.data ?? [],
    loading: query.isLoading,
    error: query.isError,
    add,
    update,
    remove,
    markPaid,
    retry: () => void query.refetch(),
  }
}

export type SavingPlannerCache = {
  state: SavingPlannerState
  plans: SavingPlan[]
}

export function savingPlannerKey(email: string | null) {
  return ['saving-planner', email] as const
}

export function useSavingPlanner() {
  const { user } = useAuth()
  const email = user?.email ?? null
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: savingPlannerKey(email),
    queryFn: getSavingPlanner,
    enabled: email !== null,
  })

  const patch = useCallback(
    (next: SavingPlannerCache) => {
      if (!email) return
      queryClient.setQueryData<SavingPlannerCache>(savingPlannerKey(email), next)
    },
    [email, queryClient],
  )

  const savePlan = useCallback(
    async (
      payday: string,
      body: { mode: SavingTierMode; customCents?: number | null; netCents: number; fixedCents: number },
    ) => {
      const result = await saveSavingPlan(payday, body)
      const prev = queryClient.getQueryData<SavingPlannerCache>(savingPlannerKey(email)) ?? {
        state: { spendEmaCents: 0, checkins: 0 },
        plans: [],
      }
      const plans = prev.plans.filter((p) => p.payday !== payday)
      plans.unshift(result.plan)
      patch({ state: prev.state, plans })
      return result
    },
    [email, patch, queryClient],
  )

  const checkin = useCallback(
    async (
      payday: string,
      body: Parameters<typeof submitSavingCheckin>[1],
    ) => {
      const result = await submitSavingCheckin(payday, body)
      const prev = queryClient.getQueryData<SavingPlannerCache>(savingPlannerKey(email)) ?? {
        state: { spendEmaCents: 0, checkins: 0 },
        plans: [],
      }
      const plans = prev.plans.filter((p) => p.payday !== payday)
      if (result.plan) plans.unshift(result.plan)
      patch({ state: result.state, plans })
      return result
    },
    [email, patch, queryClient],
  )

  return {
    state: query.data?.state ?? { spendEmaCents: 0, checkins: 0 },
    plans: query.data?.plans ?? [],
    loading: query.isLoading,
    error: query.isError,
    savePlan,
    checkin,
    retry: () => void query.refetch(),
  }
}

export function usePatchBootstrap() {
  const { user } = useAuth()
  const email = user?.email ?? null
  const queryClient = useQueryClient()
  return useCallback(
    (update: (prev: BootstrapCache) => BootstrapCache) => {
      if (!email) return
      const prev = queryClient.getQueryData<BootstrapCache>(bootstrapKey(email))
      if (!prev) return
      const next = update(prev)
      queryClient.setQueryData<BootstrapCache>(bootstrapKey(email), next)
      writeStoredBootstrap(email, next)
    },
    [email, queryClient],
  )
}
