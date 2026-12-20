import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { DebtSection } from '../../src/lib/api'
import {
  CUSTOM_SECTION_COLORS,
  DEBT_SECTION_PRESETS,
  contrastText,
  presetByName,
} from '../../src/lib/debtSections'
import { TextInput } from '../input/text_input'

type SectionTagPickerProps = {
  value: DebtSection | null
  onChange: (section: DebtSection | null) => void
  /** Names from other debts for quick reuse suggestions. */
  recent?: DebtSection[]
}

export function SectionTagPicker({ value, onChange, recent = [] }: SectionTagPickerProps) {
  const { t } = useTranslation()
  const [customOpen, setCustomOpen] = useState(false)
  const [customName, setCustomName] = useState('')
  const [customColor, setCustomColor] = useState<string>(CUSTOM_SECTION_COLORS[0])

  const suggestions = useMemo(() => {
    const seen = new Set<string>()
    const list: DebtSection[] = []
    for (const item of [...recent, ...DEBT_SECTION_PRESETS.map((p) => ({ name: p.name, color: p.color }))]) {
      const key = item.name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      list.push(item)
    }
    return list
  }, [recent])

  function select(section: DebtSection) {
    setCustomOpen(false)
    onChange(section)
  }

  function applyCustom() {
    const name = customName.trim()
    if (name.length < 1) return
    const preset = presetByName(name)
    onChange({ name, color: preset?.color ?? customColor })
    setCustomOpen(false)
    setCustomName('')
  }

  const selectedKey = value?.name.toLowerCase() ?? ''

  return (
    <fieldset className="space-y-2">
      <legend className="mb-1.5 block text-sm text-[#A1A1AA]">{t('debt.section')}</legend>
      <div className="flex flex-wrap gap-2">
        {suggestions.map((section) => {
          const active = selectedKey === section.name.toLowerCase()
          const text = contrastText(section.color)
          return (
            <button
              key={section.name}
              type="button"
              onClick={() => select(section)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-transform active:scale-[0.98] ${
                active ? 'ring-2 ring-[#C8E664] ring-offset-2 ring-offset-[#18181B]' : 'opacity-90 hover:opacity-100'
              }`}
              style={{ backgroundColor: section.color, color: text }}
            >
              {section.name}
            </button>
          )
        })}
        <button
          type="button"
          onClick={() => setCustomOpen((prev) => !prev)}
          className={`rounded-full border border-dashed px-3 py-1.5 text-xs font-medium ${
            customOpen ? 'border-[#C8E664] text-[#C8E664]' : 'border-[#3F3F46] text-[#A1A1AA] hover:border-[#52525B]'
          }`}
        >
          + {t('debt.sectionNew')}
        </button>
        {value ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="rounded-full px-2 py-1.5 text-xs text-[#71717A] hover:text-[#F4F4F5]"
          >
            ×
          </button>
        ) : null}
      </div>
      {customOpen ? (
        <div className="rounded-lg border border-[#27272A] bg-[#09090B] p-3">
          <TextInput
            label={t('debt.sectionName')}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            maxLength={40}
          />
          <p className="mt-3 text-xs text-[#71717A]">{t('debt.sectionPickColor')}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CUSTOM_SECTION_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={color}
                onClick={() => setCustomColor(color)}
                className={`h-8 w-8 rounded-full border-2 ${
                  customColor === color ? 'border-[#C8E664]' : 'border-transparent'
                }`}
                style={{ backgroundColor: color }}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={applyCustom}
            className="mt-3 min-h-9 w-full rounded-lg bg-[#27272A] text-sm font-medium text-[#F4F4F5] hover:bg-[#3F3F46]"
          >
            {t('debt.sectionNew')}
          </button>
        </div>
      ) : null}
    </fieldset>
  )
}