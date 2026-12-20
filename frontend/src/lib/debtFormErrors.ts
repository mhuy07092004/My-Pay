import { ApiError } from './api/client'

export type DebtFormErrorKey = 'errorStartDate' | 'errorName' | 'errorAmount' | 'errorTotal' | 'errorApi'

export function apiErrorCode(error: unknown): string {
  if (error instanceof ApiError) return error.code
  if (error instanceof Error && error.message) return error.message
  return 'internal'
}

/** i18n key under `debt.*` for known API codes; otherwise fall back to errorApi with raw code. */
export function apiErrorI18nKey(code: string): 'errorApiInvalid' | 'errorApiRentExists' | 'errorApiForbidden' | null {
  if (code === 'invalid') return 'errorApiInvalid'
  if (code === 'rent_exists') return 'errorApiRentExists'
  if (code === 'forbidden' || code === 'unauthorized') return 'errorApiForbidden'
  return null
}