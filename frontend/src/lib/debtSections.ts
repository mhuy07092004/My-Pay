export type DebtSectionPreset = {
  id: string
  name: string
  color: string
}

export const DEBT_SECTION_PRESETS: DebtSectionPreset[] = [
  { id: 'afterpay', name: 'AfterPay', color: '#B2FCE4' },
  { id: 'paypal', name: 'PayPal', color: '#003087' },
  { id: 'zip', name: 'Zip', color: '#1A0826' },
  { id: 'klarna', name: 'Klarna', color: '#FFB3C7' },
  { id: 'humm', name: 'Humm', color: '#FF6B35' },
  { id: 'credit-card', name: 'Credit Card', color: '#6366F1' },
  { id: 'personal-loan', name: 'Personal Loan', color: '#14B8A6' },
  { id: 'other', name: 'Other', color: '#71717A' },
]

/** Swatches for user-created section tags. */
export const CUSTOM_SECTION_COLORS = [
  '#C8E664',
  '#22C55E',
  '#3B82F6',
  '#A855F7',
  '#F97316',
  '#EF4444',
  '#EC4899',
  '#EAB308',
] as const

export function contrastText(hex: string): '#000000' | '#FFFFFF' {
  const raw = hex.replace('#', '')
  const r = parseInt(raw.slice(0, 2), 16)
  const g = parseInt(raw.slice(2, 4), 16)
  const b = parseInt(raw.slice(4, 6), 16)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return luminance > 0.62 ? '#000000' : '#FFFFFF'
}

export function presetByName(name: string): DebtSectionPreset | undefined {
  const key = name.trim().toLowerCase()
  return DEBT_SECTION_PRESETS.find((preset) => preset.name.toLowerCase() === key)
}